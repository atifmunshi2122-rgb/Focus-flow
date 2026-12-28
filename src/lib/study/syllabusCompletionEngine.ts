/**
 * FocusFlow Study OS — Syllabus Completion Engine
 *
 * Pure, deterministic planning and progress engine layered directly on top of
 * existing Study OS records (`AcademicTier`, `StudySubject`, `StudyTopic`,
 * `StudyRevision`, `StudyMistake`), Task Section, and Availability Manager
 * (`personalRoutineEngine` + `collegeScheduleEngine`).
 *
 * Key invariants:
 * - Study OS remains the single authoritative source of truth for syllabus & progress.
 * - Never duplicates syllabus records; goals reference original topic IDs only.
 * - Keeps Learning (`theory`), Practice (`practice`), and Revision (`revisionCount` /
 *   `StudyRevision`) strictly independent — completing one never auto-completes another.
 * - Uses stable occurrence IDs (`syl:<goalId>:<topicId>:<activity>`) for idempotency.
 * - Never schedules inside College/Coaching/Sleep/busy windows or mutates completed history.
 */

import type { StudyMistake, StudyRevision, StudySubject, StudyTopic } from '../../types/study.ts';
import type { CollegeScheduleConfig, WeekdayIndex } from '../../features/dailyMissionEngine/engine/collegeScheduleEngine.ts';
import { parseTimeToMinute } from '../../features/dailyMissionEngine/engine/collegeScheduleEngine.ts';
import { computeFreeTimeWindows } from '../../features/dailyMissionEngine/engine/calendarMissionAllocator.ts';
import {
  analyzeScheduleFeasibility,
  resolvePersonalRoutineForDate,
  type PersonalRoutineConfig,
  type ScheduleFeasibilityReport,
} from '../../features/dailyMissionEngine/engine/personalRoutineEngine.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export type SyllabusTargetScope = 'semester' | 'subject' | 'module' | 'topics';

export type LearningProgressState = 'not_started' | 'in_progress' | 'learned' | 'needs_review';
export type PracticeProgressState = 'not_started' | 'in_progress' | 'practice_completed';
export type RevisionProgressState = 'not_scheduled' | 'revision_pending' | 'revision_completed';

export type SyllabusActivityType = 'learning' | 'practice' | 'revision' | 'mistake_review';

export type SyllabusGoalStatus = 'active' | 'paused' | 'completed';

export interface SyllabusDurationDefaults {
  learningMinutes: number;
  practiceMinutes: number;
  revisionMinutes: number;
  mistakeReviewMinutes: number;
}

export const DEFAULT_SYLLABUS_DURATIONS: SyllabusDurationDefaults = {
  learningMinutes: 45,
  practiceMinutes: 30,
  revisionMinutes: 20,
  mistakeReviewMinutes: 20,
};

export interface SyllabusCompletionGoal {
  id: string;
  userId: string;
  name: string;
  scope: SyllabusTargetScope;
  /** Optional AcademicTier / semester ID */
  tierId?: string | null;
  /** Original StudySubject IDs referenced by this goal */
  subjectIds: string[];
  /** Optional unit/module names filter */
  units?: string[];
  /** Authoritative original StudyTopic IDs (never duplicated) */
  topicIds: string[];
  startDate: string; // YYYY-MM-DD
  targetDate: string; // YYYY-MM-DD
  availableWeekdays: WeekdayIndex[];
  dailyStudyMinutes: number;
  maxDailyStudyMinutes: number;
  preferredStudyStartTime?: string;
  preferredStudyEndTime?: string;
  priority: 'low' | 'medium' | 'high';
  difficultyMultiplier?: number; // 0.75 .. 1.5
  requirePractice: boolean;
  requireRevision: boolean;
  /** Preserve syllabus sequence; if true, independent topics can run in parallel */
  allowParallelIndependentTopics?: boolean;
  /** When true, mandatory practice must finish before dependent topics start learning */
  requirePracticeBeforeNextDependent?: boolean;
  /** Optional topic prerequisite map: topicId -> prerequisite topicIds */
  prerequisiteMap?: Record<string, string[]>;
  /** Optional per-topic estimated duration overrides (minutes) */
  durationOverrides?: Record<string, Partial<SyllabusDurationDefaults>>;
  /** Topics explicitly excluded from revision */
  excludedRevisionTopicIds?: string[];
  examName?: string;
  examDate?: string;
  status: SyllabusGoalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface TopicThreeDimensionState {
  topicId: string;
  subjectCode: string;
  unit: string;
  topic: string;
  subtopic: string;
  learning: LearningProgressState;
  practice: PracticeProgressState;
  revision: RevisionProgressState;
  unresolvedMistakesCount: number;
  isFullyComplete: boolean;
  pendingActivities: SyllabusActivityType[];
  estimatedMinutes: {
    learning: number;
    practice: number;
    revision: number;
    totalRemaining: number;
  };
}

export interface SyllabusWorkloadAnalysis {
  goalId: string;
  totalSelectedTopics: number;
  completedTopics: number;
  inProgressTopics: number;
  pendingTopics: number;
  remainingLearningTopics: number;
  remainingPracticeTopics: number;
  remainingRevisionTopics: number;
  estimatedLearningMinutes: number;
  estimatedPracticeMinutes: number;
  estimatedRevisionMinutes: number;
  totalRemainingMinutes: number;
  availableDaysCount: number;
  availableMinutesBeforeDeadline: number;
  requiredAverageMinutesPerDay: number;
  feasibility: ScheduleFeasibilityReport;
  topicStates: TopicThreeDimensionState[];
}

export interface PlannedSyllabusTask {
  /** Deterministic idempotent occurrence ID: `syl:<goalId>:<topicId>:<activityType>` */
  occurrenceId: string;
  goalId: string;
  topicId: string;
  subjectCode: string;
  unit: string;
  topicTitle: string;
  subtopicTitle: string;
  activityType: SyllabusActivityType;
  title: string;
  scheduledDate: string; // YYYY-MM-DD
  startMinute: number | null;
  endMinute: number | null;
  estimatedMinutes: number;
  priority: 'low' | 'medium' | 'high';
  status: 'pending' | 'in_progress' | 'completed' | 'missed' | 'skipped';
  locked?: boolean;
  originalPlannedDate: string;
  linkedMistakeIds?: string[];
}

export interface DailySyllabusPlanResult {
  goalId: string;
  tasks: PlannedSyllabusTask[];
  unplacedOccurrenceIds: string[];
  preservedLockedCount: number;
  skippedCompletedCount: number;
  blockedByPrerequisiteTopicIds: string[];
  feasibility: ScheduleFeasibilityReport;
}

export interface SyllabusGoalDashboard {
  goalId: string;
  goalName: string;
  status: SyllabusGoalStatus;
  totalTopics: number;
  fullyCompletedTopics: number;
  overallCompletionPct: number;
  learningCompletedTopics: number;
  learningCompletionPct: number;
  practiceCompletedTopics: number;
  practiceCompletionPct: number;
  revisionCompletedTopics: number;
  revisionCompletionPct: number;
  remainingMinutes: number;
  missedTasksCount: number;
  subjectBreakdown: Array<{
    subjectCode: string;
    total: number;
    completed: number;
    completionPct: number;
  }>;
  moduleBreakdown: Array<{
    unit: string;
    total: number;
    completed: number;
    completionPct: number;
  }>;
  explainableRule: string;
}

/* ─── Date & Helpers ───────────────────────────────────────────────────────── */

function addDaysIso(dateStr: string, days: number): string {
  const ms = Date.parse(`${dateStr}T12:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function diffDaysInclusive(startDate: string, endDate: string): number {
  const s = Date.parse(`${startDate}T12:00:00Z`);
  const e = Date.parse(`${endDate}T12:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
  return Math.floor((e - s) / 86_400_000) + 1;
}

function weekdayOfIso(dateStr: string): WeekdayIndex {
  return new Date(`${dateStr}T12:00:00Z`).getUTCDay() as WeekdayIndex;
}

function clampMultiplier(val?: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 1;
  return Math.max(0.5, Math.min(2, val));
}

export function buildSyllabusOccurrenceId(
  goalId: string,
  topicId: string,
  activityType: SyllabusActivityType
): string {
  return `syl:${goalId}:${topicId}:${activityType}`;
}

/* ─── 1. Existing Syllabus Selection (Zero Duplication) ─────────────────────── */

export function selectExistingSyllabusTopics(input: {
  subjects: readonly StudySubject[];
  topics: readonly StudyTopic[];
  scope: SyllabusTargetScope;
  tierId?: string | null;
  subjectIds?: readonly string[];
  units?: readonly string[];
  topicIds?: readonly string[];
}): StudyTopic[] {
  const activeSubjects = input.subjects.filter((s) => !s.deletedAt);
  const activeTopics = input.topics.filter((t) => !t.deletedAt);

  const selectedTopicIdSet = new Set(input.topicIds ?? []);
  const selectedSubjectIdSet = new Set(input.subjectIds ?? []);
  const selectedUnitSet = new Set((input.units ?? []).map((u) => u.trim().toLowerCase()));

  let allowedSubjectCodes: Set<string> | null = null;
  if (input.scope === 'semester' && input.tierId) {
    allowedSubjectCodes = new Set(
      activeSubjects
        .filter((s) => s.tierId === input.tierId)
        .map((s) => s.code.toLowerCase())
    );
  } else if (
    (input.scope === 'subject' || input.scope === 'module') &&
    selectedSubjectIdSet.size > 0
  ) {
    allowedSubjectCodes = new Set(
      activeSubjects
        .filter((s) => selectedSubjectIdSet.has(s.id) || selectedSubjectIdSet.has(s.code))
        .map((s) => s.code.toLowerCase())
    );
  }

  const matched = activeTopics.filter((t) => {
    if (input.scope === 'topics') {
      return selectedTopicIdSet.has(t.id);
    }
    if (allowedSubjectCodes && !allowedSubjectCodes.has(t.subjectCode.toLowerCase())) {
      return false;
    }
    if (input.scope === 'module' && selectedUnitSet.size > 0) {
      return selectedUnitSet.has(t.unit.trim().toLowerCase());
    }
    return true;
  });

  // Deterministic syllabus order: subjectCode -> unit -> rowIndex -> topic -> subtopic -> id
  return [...matched].sort(
    (a, b) =>
      a.subjectCode.localeCompare(b.subjectCode) ||
      a.unit.localeCompare(b.unit) ||
      (a.rowIndex ?? 999999) - (b.rowIndex ?? 999999) ||
      a.topic.localeCompare(b.topic) ||
      a.subtopic.localeCompare(b.subtopic) ||
      a.id.localeCompare(b.id)
  );
}

/* ─── 2. Three Independent Progress Dimensions ──────────────────────────────── */

export function deriveTopicThreeDimensionProgress(input: {
  topic: StudyTopic;
  goal: Pick<
    SyllabusCompletionGoal,
    | 'requirePractice'
    | 'requireRevision'
    | 'difficultyMultiplier'
    | 'durationOverrides'
    | 'excludedRevisionTopicIds'
  >;
  revisions?: readonly StudyRevision[];
  mistakes?: readonly StudyMistake[];
  defaults?: SyllabusDurationDefaults;
  partialLearningTopicIds?: ReadonlySet<string>;
  partialPracticeTopicIds?: ReadonlySet<string>;
}): TopicThreeDimensionState {
  const { topic, goal } = input;
  const defs = input.defaults ?? DEFAULT_SYLLABUS_DURATIONS;
  const mult = clampMultiplier(goal.difficultyMultiplier);
  const override = goal.durationOverrides?.[topic.id];

  const topicRevs = (input.revisions ?? []).filter(
    (r) => !r.deletedAt && r.topicId === topic.id
  );
  const unresolvedMistakes = (input.mistakes ?? []).filter(
    (m) =>
      !m.deletedAt &&
      !m.resolved &&
      m.subjectCode.toLowerCase() === topic.subjectCode.toLowerCase() &&
      m.topic.trim().toLowerCase() === topic.topic.trim().toLowerCase()
  );

  // Dimension A: Learning (`theory`)
  let learning: LearningProgressState = 'not_started';
  if (topic.theory) {
    learning = unresolvedMistakes.some((m) => m.severity === 'High')
      ? 'needs_review'
      : 'learned';
  } else if (input.partialLearningTopicIds?.has(topic.id)) {
    learning = 'in_progress';
  }

  // Dimension B: Practice (`practice`)
  let practice: PracticeProgressState = 'not_started';
  if (topic.practice) {
    practice = 'practice_completed';
  } else if (input.partialPracticeTopicIds?.has(topic.id)) {
    practice = 'in_progress';
  }

  // Dimension C: Revision (`revisionCount` / `StudyRevision`)
  const excludedFromRevision =
    goal.excludedRevisionTopicIds?.includes(topic.id) ?? false;
  let revision: RevisionProgressState = 'not_scheduled';
  if (
    topic.revisionCount > 0 ||
    topicRevs.some((r) => r.status === 'mastered')
  ) {
    revision = 'revision_completed';
  } else if (topicRevs.some((r) => r.status === 'scheduled' || r.status === 'due' || r.status === 'overdue')) {
    revision = 'revision_pending';
  }

  const pendingActivities: SyllabusActivityType[] = [];
  if (!topic.theory) {
    pendingActivities.push('learning');
  }
  if (goal.requirePractice && !topic.practice) {
    pendingActivities.push('practice');
  }
  if (goal.requireRevision && !excludedFromRevision && revision !== 'revision_completed') {
    pendingActivities.push('revision');
  }

  const learnMins = Math.max(
    5,
    Math.round((override?.learningMinutes ?? defs.learningMinutes) * mult)
  );
  const pracMins = Math.max(
    5,
    Math.round((override?.practiceMinutes ?? defs.practiceMinutes) * mult)
  );
  const revMins = Math.max(
    5,
    Math.round((override?.revisionMinutes ?? defs.revisionMinutes) * mult)
  );

  const remLearn = pendingActivities.includes('learning') ? learnMins : 0;
  const remPrac = pendingActivities.includes('practice') ? pracMins : 0;
  const remRev = pendingActivities.includes('revision') ? revMins : 0;

  return {
    topicId: topic.id,
    subjectCode: topic.subjectCode,
    unit: topic.unit,
    topic: topic.topic,
    subtopic: topic.subtopic,
    learning,
    practice,
    revision,
    unresolvedMistakesCount: unresolvedMistakes.length,
    isFullyComplete: pendingActivities.length === 0,
    pendingActivities,
    estimatedMinutes: {
      learning: learnMins,
      practice: pracMins,
      revision: revMins,
      totalRemaining: remLearn + remPrac + remRev,
    },
  };
}

/* ─── 3. Workload & Deadline Feasibility Analysis ──────────────────────────── */

function computeAvailableDayWindows(input: {
  dateStr: string;
  goal: SyllabusCompletionGoal;
  routineConfig?: PersonalRoutineConfig | null;
  collegeConfig?: CollegeScheduleConfig | null;
  uid?: string;
}): Array<{ startMinute: number; endMinute: number; durationMinutes: number }> {
  const wd = weekdayOfIso(input.dateStr);
  if (!input.goal.availableWeekdays.includes(wd)) return [];

  const prefStart = parseTimeToMinute(
    input.goal.preferredStudyStartTime ||
      input.routineConfig?.preferredStudyStartTime ||
      '07:00',
    420
  );
  const prefEnd = parseTimeToMinute(
    input.goal.preferredStudyEndTime ||
      input.routineConfig?.preferredStudyEndTime ||
      '22:00',
    1320
  );
  const winEnd = prefEnd > prefStart ? prefEnd : 1320;

  if (!input.routineConfig) {
    const dur = Math.min(winEnd - prefStart, Math.max(15, input.goal.dailyStudyMinutes));
    return [{ startMinute: prefStart, endMinute: prefStart + dur, durationMinutes: dur }];
  }

  const noon = new Date(`${input.dateStr}T12:00:00Z`);
  const resolved = resolvePersonalRoutineForDate(
    input.routineConfig,
    input.collegeConfig,
    noon,
    input.uid ?? 'guest'
  );
  const busy = resolved.intervals.filter((i) => !i.allowsMissionsNow);
  return computeFreeTimeWindows({
    intervals: busy.map((b) => ({
      intervalId: b.id,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      kind: 'hard_block' as const,
    })),
    workStartMinute: prefStart,
    workEndMinute: winEnd,
  });
}

export function analyzeSyllabusWorkload(input: {
  goal: SyllabusCompletionGoal;
  topics: readonly StudyTopic[];
  revisions?: readonly StudyRevision[];
  mistakes?: readonly StudyMistake[];
  routineConfig?: PersonalRoutineConfig | null;
  collegeConfig?: CollegeScheduleConfig | null;
  defaults?: SyllabusDurationDefaults;
  nowDateStr?: string;
  uid?: string;
}): SyllabusWorkloadAnalysis {
  const goalTopicSet = new Set(input.goal.topicIds);
  const selectedTopics = input.topics.filter(
    (t) => !t.deletedAt && goalTopicSet.has(t.id)
  );

  const topicStates = selectedTopics.map((topic) =>
    deriveTopicThreeDimensionProgress({
      topic,
      goal: input.goal,
      revisions: input.revisions,
      mistakes: input.mistakes,
      defaults: input.defaults,
    })
  );

  let completedTopics = 0;
  let inProgressTopics = 0;
  let pendingTopics = 0;
  let remainingLearningTopics = 0;
  let remainingPracticeTopics = 0;
  let remainingRevisionTopics = 0;
  let estimatedLearningMinutes = 0;
  let estimatedPracticeMinutes = 0;
  let estimatedRevisionMinutes = 0;

  for (const st of topicStates) {
    if (st.isFullyComplete) {
      completedTopics++;
    } else if (st.learning === 'learned' || st.learning === 'in_progress' || st.practice !== 'not_started') {
      inProgressTopics++;
    } else {
      pendingTopics++;
    }

    if (st.pendingActivities.includes('learning')) {
      remainingLearningTopics++;
      estimatedLearningMinutes += st.estimatedMinutes.learning;
    }
    if (st.pendingActivities.includes('practice')) {
      remainingPracticeTopics++;
      estimatedPracticeMinutes += st.estimatedMinutes.practice;
    }
    if (st.pendingActivities.includes('revision')) {
      remainingRevisionTopics++;
      estimatedRevisionMinutes += st.estimatedMinutes.revision;
    }
  }

  const totalRemainingMinutes =
    estimatedLearningMinutes + estimatedPracticeMinutes + estimatedRevisionMinutes;

  const effectiveStart =
    input.nowDateStr && input.nowDateStr > input.goal.startDate
      ? input.nowDateStr
      : input.goal.startDate;
  const totalDays = diffDaysInclusive(effectiveStart, input.goal.targetDate);
  const dailyCap = Math.max(
    15,
    Math.min(
      input.goal.maxDailyStudyMinutes || input.goal.dailyStudyMinutes,
      input.goal.dailyStudyMinutes
    )
  );

  let availableDaysCount = 0;
  let availableMinutesBeforeDeadline = 0;
  for (let i = 0; i < totalDays; i++) {
    const dateStr = addDaysIso(effectiveStart, i);
    const windows = computeAvailableDayWindows({
      dateStr,
      goal: input.goal,
      routineConfig: input.routineConfig,
      collegeConfig: input.collegeConfig,
      uid: input.uid,
    });
    const freeTotal = windows.reduce((sum, w) => sum + w.durationMinutes, 0);
    if (freeTotal >= 15) {
      availableDaysCount++;
      availableMinutesBeforeDeadline += Math.min(freeTotal, dailyCap);
    }
  }

  const requiredAverageMinutesPerDay =
    availableDaysCount > 0 ? Math.ceil(totalRemainingMinutes / availableDaysCount) : totalRemainingMinutes;

  const feasibility = analyzeScheduleFeasibility({
    requiredMinutes: totalRemainingMinutes,
    availableMinutes: availableMinutesBeforeDeadline,
    daysRemaining: Math.max(1, availableDaysCount),
  });

  return {
    goalId: input.goal.id,
    totalSelectedTopics: selectedTopics.length,
    completedTopics,
    inProgressTopics,
    pendingTopics,
    remainingLearningTopics,
    remainingPracticeTopics,
    remainingRevisionTopics,
    estimatedLearningMinutes,
    estimatedPracticeMinutes,
    estimatedRevisionMinutes,
    totalRemainingMinutes,
    availableDaysCount,
    availableMinutesBeforeDeadline,
    requiredAverageMinutesPerDay,
    feasibility,
    topicStates,
  };
}

/* ─── 4. Deterministic Daily Study Plan Generator ───────────────────────────── */

export function generateSyllabusDailyPlan(input: {
  goal: SyllabusCompletionGoal;
  topics: readonly StudyTopic[];
  existingTasks?: readonly PlannedSyllabusTask[];
  revisions?: readonly StudyRevision[];
  mistakes?: readonly StudyMistake[];
  routineConfig?: PersonalRoutineConfig | null;
  collegeConfig?: CollegeScheduleConfig | null;
  defaults?: SyllabusDurationDefaults;
  nowDateStr?: string;
  uid?: string;
}): DailySyllabusPlanResult {
  const { goal } = input;
  const existing = input.existingTasks ?? [];

  if (goal.status === 'paused' || goal.status === 'completed') {
    return {
      goalId: goal.id,
      tasks: existing.filter((t) => t.goalId === goal.id),
      unplacedOccurrenceIds: [],
      preservedLockedCount: existing.filter((t) => t.goalId === goal.id && t.locked).length,
      skippedCompletedCount: 0,
      blockedByPrerequisiteTopicIds: [],
      feasibility: {
        feasible: true,
        requiredMinutes: 0,
        availableMinutes: 0,
        shortfallMinutes: 0,
        explanation:
          goal.status === 'paused'
            ? 'Goal is paused — existing history preserved and no new tasks generated.'
            : 'Goal is completed.',
        suggestions: [],
      },
    };
  }

  const analysis = analyzeSyllabusWorkload({
    goal,
    topics: input.topics,
    revisions: input.revisions,
    mistakes: input.mistakes,
    routineConfig: input.routineConfig,
    collegeConfig: input.collegeConfig,
    defaults: input.defaults,
    nowDateStr: input.nowDateStr,
    uid: input.uid,
  });

  // Preserve locked or already-completed occurrences without duplicating them
  const preservedByOccId = new Map<string, PlannedSyllabusTask>();
  for (const t of existing) {
    if (t.goalId === goal.id && (t.locked || t.status === 'completed')) {
      preservedByOccId.set(t.occurrenceId, t);
    }
  }

  const completedTopicSet = new Set(
    analysis.topicStates
      .filter((s) =>
        goal.requirePracticeBeforeNextDependent ? s.isFullyComplete : s.learning === 'learned' || s.learning === 'needs_review'
      )
      .map((s) => s.topicId)
  );

  // Build ordered activity queue honoring prerequisites and syllabus sequence
  const queue: Array<{
    occurrenceId: string;
    topicId: string;
    subjectCode: string;
    unit: string;
    topicTitle: string;
    subtopicTitle: string;
    activityType: SyllabusActivityType;
    estimatedMinutes: number;
  }> = [];

  const blockedByPrerequisiteTopicIds: string[] = [];
  let skippedCompletedCount = 0;

  for (const st of analysis.topicStates) {
    if (st.isFullyComplete) {
      skippedCompletedCount++;
      continue;
    }
    const prereqs = goal.prerequisiteMap?.[st.topicId] ?? [];
    const prereqsMet = prereqs.every((pId) => completedTopicSet.has(pId));
    if (!prereqsMet) {
      blockedByPrerequisiteTopicIds.push(st.topicId);
      continue;
    }

    for (const act of st.pendingActivities) {
      const occId = buildSyllabusOccurrenceId(goal.id, st.topicId, act);
      if (preservedByOccId.has(occId)) continue;
      const mins =
        act === 'learning'
          ? st.estimatedMinutes.learning
          : act === 'practice'
            ? st.estimatedMinutes.practice
            : st.estimatedMinutes.revision;
      queue.push({
        occurrenceId: occId,
        topicId: st.topicId,
        subjectCode: st.subjectCode,
        unit: st.unit,
        topicTitle: st.topic,
        subtopicTitle: st.subtopic,
        activityType: act,
        estimatedMinutes: mins,
      });
    }
  }

  const effectiveStart =
    input.nowDateStr && input.nowDateStr > goal.startDate
      ? input.nowDateStr
      : goal.startDate;
  const totalDays = diffDaysInclusive(effectiveStart, goal.targetDate);
  const dailyCap = Math.max(
    15,
    Math.min(goal.maxDailyStudyMinutes || goal.dailyStudyMinutes, goal.dailyStudyMinutes)
  );
  const breakMins = Math.max(
    0,
    Math.round(
      input.routineConfig?.minBreakBetweenDemandingMinutes ??
        input.routineConfig?.transitionBufferMinutes ??
        5
    )
  );

  // Separate revision tasks so they can be naturally balanced after learning/practice
  const placed: PlannedSyllabusTask[] = Array.from(preservedByOccId.values());
  const occupiedByDay = new Map<string, Array<{ start: number; end: number }>>();
  const usedMinutesByDay = new Map<string, number>();

  for (const p of placed) {
    if (p.status === 'completed') continue;
    usedMinutesByDay.set(p.scheduledDate, (usedMinutesByDay.get(p.scheduledDate) ?? 0) + p.estimatedMinutes);
    if (p.startMinute !== null && p.endMinute !== null) {
      const arr = occupiedByDay.get(p.scheduledDate) ?? [];
      arr.push({ start: p.startMinute, end: p.endMinute });
      occupiedByDay.set(p.scheduledDate, arr);
    }
  }

  const unplacedOccurrenceIds: string[] = [];

  for (const item of queue) {
    let wasPlaced = false;
    // Reserve final day(s) preferentially for revision when >= 3 days exist
    const startOffset =
      item.activityType === 'revision' && totalDays >= 3 ? Math.max(1, totalDays - 2) : 0;

    for (let pass = 0; pass < 2 && !wasPlaced; pass++) {
      const begin = pass === 0 ? startOffset : 0;
      for (let d = begin; d < totalDays && !wasPlaced; d++) {
        const dateStr = addDaysIso(effectiveStart, d);
        const alreadyUsed = usedMinutesByDay.get(dateStr) ?? 0;
        if (alreadyUsed + item.estimatedMinutes > dailyCap) continue;

        const baseWindows = computeAvailableDayWindows({
          dateStr,
          goal,
          routineConfig: input.routineConfig,
          collegeConfig: input.collegeConfig,
          uid: input.uid,
        });
        const taken = occupiedByDay.get(dateStr) ?? [];
        const windows =
          taken.length === 0
            ? baseWindows
            : computeFreeTimeWindows({
                intervals: taken.map((x, idx) => ({
                  intervalId: `occ_${dateStr}_${idx}`,
                  startMinute: x.start,
                  endMinute: x.end,
                  kind: 'hard_block' as const,
                })),
                workStartMinute: baseWindows[0]?.startMinute ?? 420,
                workEndMinute: baseWindows[baseWindows.length - 1]?.endMinute ?? 1320,
              }).filter((w) =>
                baseWindows.some(
                  (bw) => w.startMinute >= bw.startMinute && w.endMinute <= bw.endMinute
                )
              );

        const fit = windows.find((w) => w.durationMinutes >= item.estimatedMinutes);
        if (!fit) continue;

        const startMinute = fit.startMinute;
        const endMinute = startMinute + item.estimatedMinutes;
        const label =
          item.activityType === 'learning'
            ? 'Learn'
            : item.activityType === 'practice'
              ? 'Practice'
              : item.activityType === 'revision'
                ? 'Revise'
                : 'Review Mistakes';

        placed.push({
          occurrenceId: item.occurrenceId,
          goalId: goal.id,
          topicId: item.topicId,
          subjectCode: item.subjectCode,
          unit: item.unit,
          topicTitle: item.topicTitle,
          subtopicTitle: item.subtopicTitle,
          activityType: item.activityType,
          title: `[${item.subjectCode.replace(/^Sub_/i, '')}] ${label}: ${item.subtopicTitle}`,
          scheduledDate: dateStr,
          startMinute,
          endMinute,
          estimatedMinutes: item.estimatedMinutes,
          priority: goal.priority,
          status: 'pending',
          locked: false,
          originalPlannedDate: dateStr,
        });

        const arr = occupiedByDay.get(dateStr) ?? [];
        arr.push({ start: startMinute, end: Math.min(1440, endMinute + breakMins) });
        occupiedByDay.set(dateStr, arr);
        usedMinutesByDay.set(dateStr, alreadyUsed + item.estimatedMinutes);
        wasPlaced = true;
      }
    }

    if (!wasPlaced) {
      unplacedOccurrenceIds.push(item.occurrenceId);
    }
  }

  placed.sort(
    (a, b) =>
      a.scheduledDate.localeCompare(b.scheduledDate) ||
      (a.startMinute ?? 9999) - (b.startMinute ?? 9999) ||
      a.occurrenceId.localeCompare(b.occurrenceId)
  );

  return {
    goalId: goal.id,
    tasks: placed,
    unplacedOccurrenceIds,
    preservedLockedCount: Array.from(preservedByOccId.values()).filter((t) => t.locked).length,
    skippedCompletedCount,
    blockedByPrerequisiteTopicIds,
    feasibility: analysis.feasibility,
  };
}

/* ─── 5. Dimension-Isolated Completion Sync ─────────────────────────────────── */

/**
 * Updates ONLY the dimension corresponding to `activityType`:
 * - `learning` -> sets `theory: true` (does NOT touch `practice` or `revisionCount`)
 * - `practice` -> sets `practice: true` (does NOT touch `theory` or `revisionCount`)
 * - `revision` / `mistake_review` -> increments `revisionCount` (does NOT reset `theory` or `practice`)
 */
export function applySyllabusTaskCompletion(
  topic: StudyTopic,
  activityType: SyllabusActivityType,
  nowIso: string = new Date().toISOString()
): { updatedTopic: StudyTopic; changed: boolean } {
  if (topic.deletedAt) {
    return { updatedTopic: topic, changed: false };
  }
  if (activityType === 'learning') {
    if (topic.theory) return { updatedTopic: topic, changed: false };
    return {
      updatedTopic: { ...topic, theory: true, updatedAt: nowIso },
      changed: true,
    };
  }
  if (activityType === 'practice') {
    if (topic.practice) return { updatedTopic: topic, changed: false };
    return {
      updatedTopic: { ...topic, practice: true, updatedAt: nowIso },
      changed: true,
    };
  }
  // Revision or mistake review preserves theory & practice history
  return {
    updatedTopic: {
      ...topic,
      revisionCount: (topic.revisionCount || 0) + 1,
      updatedAt: nowIso,
    },
    changed: true,
  };
}

/* ─── 6. Missed Task Recovery & Safe Replanning ─────────────────────────────── */

export function recoverMissedSyllabusTasks(input: {
  tasks: readonly PlannedSyllabusTask[];
  todayStr: string;
}): {
  updatedTasks: PlannedSyllabusTask[];
  newlyMissedCount: number;
} {
  let newlyMissedCount = 0;
  const updatedTasks = input.tasks.map((t) => {
    if (
      (t.status === 'pending' || t.status === 'in_progress') &&
      t.scheduledDate < input.todayStr
    ) {
      newlyMissedCount++;
      return {
        ...t,
        status: 'missed' as const,
        // Keep originalPlannedDate strictly preserved
        originalPlannedDate: t.originalPlannedDate || t.scheduledDate,
      };
    }
    return t;
  });
  return { updatedTasks, newlyMissedCount };
}

export function replanSyllabusGoal(input: {
  goal: SyllabusCompletionGoal;
  patch: Partial<
    Pick<
      SyllabusCompletionGoal,
      | 'targetDate'
      | 'status'
      | 'dailyStudyMinutes'
      | 'maxDailyStudyMinutes'
      | 'availableWeekdays'
      | 'requirePractice'
      | 'requireRevision'
      | 'topicIds'
      | 'units'
    >
  >;
  topics: readonly StudyTopic[];
  existingTasks: readonly PlannedSyllabusTask[];
  routineConfig?: PersonalRoutineConfig | null;
  collegeConfig?: CollegeScheduleConfig | null;
  nowDateStr?: string;
  uid?: string;
}): {
  updatedGoal: SyllabusCompletionGoal;
  plan: DailySyllabusPlanResult;
} {
  const updatedGoal: SyllabusCompletionGoal = {
    ...input.goal,
    ...input.patch,
    updatedAt: new Date().toISOString(),
  };
  const plan = generateSyllabusDailyPlan({
    goal: updatedGoal,
    topics: input.topics,
    existingTasks: input.existingTasks,
    routineConfig: input.routineConfig,
    collegeConfig: input.collegeConfig,
    nowDateStr: input.nowDateStr,
    uid: input.uid,
  });
  return { updatedGoal, plan };
}

/* ─── 7. Authoritative Progress Dashboard ───────────────────────────────────── */

export function computeSyllabusGoalDashboard(input: {
  goal: SyllabusCompletionGoal;
  topics: readonly StudyTopic[];
  tasks?: readonly PlannedSyllabusTask[];
  revisions?: readonly StudyRevision[];
  mistakes?: readonly StudyMistake[];
}): SyllabusGoalDashboard {
  const goalTopicSet = new Set(input.goal.topicIds);
  const selectedTopics = input.topics.filter(
    (t) => !t.deletedAt && goalTopicSet.has(t.id)
  );
  const states = selectedTopics.map((topic) =>
    deriveTopicThreeDimensionProgress({
      topic,
      goal: input.goal,
      revisions: input.revisions,
      mistakes: input.mistakes,
    })
  );

  const total = states.length;
  const fullyCompleted = states.filter((s) => s.isFullyComplete).length;
  const learnDone = states.filter((s) => s.learning === 'learned' || s.learning === 'needs_review').length;
  const pracDone = states.filter((s) => s.practice === 'practice_completed').length;
  const revDone = states.filter((s) => s.revision === 'revision_completed').length;
  const remainingMinutes = states.reduce((sum, s) => sum + s.estimatedMinutes.totalRemaining, 0);

  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : 0);

  const bySub = new Map<string, { total: number; completed: number }>();
  const byMod = new Map<string, { total: number; completed: number }>();
  for (const s of states) {
    const sub = bySub.get(s.subjectCode) ?? { total: 0, completed: 0 };
    sub.total++;
    if (s.isFullyComplete) sub.completed++;
    bySub.set(s.subjectCode, sub);

    const mod = byMod.get(s.unit) ?? { total: 0, completed: 0 };
    mod.total++;
    if (s.isFullyComplete) mod.completed++;
    byMod.set(s.unit, mod);
  }

  const missedTasksCount = (input.tasks ?? []).filter(
    (t) => t.goalId === input.goal.id && t.status === 'missed'
  ).length;

  const reqParts = ['Learning'];
  if (input.goal.requirePractice) reqParts.push('Practice');
  if (input.goal.requireRevision) reqParts.push('Revision');

  return {
    goalId: input.goal.id,
    goalName: input.goal.name,
    status: input.goal.status,
    totalTopics: total,
    fullyCompletedTopics: fullyCompleted,
    overallCompletionPct: pct(fullyCompleted, total),
    learningCompletedTopics: learnDone,
    learningCompletionPct: pct(learnDone, total),
    practiceCompletedTopics: pracDone,
    practiceCompletionPct: pct(pracDone, total),
    revisionCompletedTopics: revDone,
    revisionCompletionPct: pct(revDone, total),
    remainingMinutes,
    missedTasksCount,
    subjectBreakdown: Array.from(bySub.entries()).map(([subjectCode, v]) => ({
      subjectCode,
      total: v.total,
      completed: v.completed,
      completionPct: pct(v.completed, v.total),
    })),
    moduleBreakdown: Array.from(byMod.entries()).map(([unit, v]) => ({
      unit,
      total: v.total,
      completed: v.completed,
      completionPct: pct(v.completed, v.total),
    })),
    explainableRule: `A topic counts as fully complete only after finishing: ${reqParts.join(' + ')}.`,
  };
}

/* ─── 8. UID-Isolated Persistence Helpers ───────────────────────────────────── */

const SYLLABUS_GOALS_PREFIX = 'focusflow:syllabus_goals:';

export function getSyllabusGoalsStorageKey(uid?: string | null): string {
  return `${SYLLABUS_GOALS_PREFIX}${(uid || 'guest').trim() || 'guest'}`;
}

export function loadSyllabusGoals(uid?: string | null): SyllabusCompletionGoal[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getSyllabusGoalsStorageKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSyllabusGoals(
  uid: string | null | undefined,
  goals: readonly SyllabusCompletionGoal[]
): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(getSyllabusGoalsStorageKey(uid), JSON.stringify(goals));
  } catch {
    // Ignore storage quota errors
  }
}
