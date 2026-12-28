/**
 * FocusFlow Life OS — College Class Outcome & Academic Follow-up Engine
 *
 * Manages actual class outcomes, missed-class recovery, lecture follow-ups,
 * homework/assignments, and explicit-approval conversion into Study OS
 * `StudyPlanTask` records via `api.saveStudyPlanTask`.
 *
 * Invariants:
 * - Never auto-marks a class as `attended` simply because its time passed.
 * - Uses stable identities for recurring entry, occurrence, follow-up, and homework.
 * - Timetable edits never duplicate historical class sessions.
 * - Never creates duplicate Study OS topics or tasks.
 * - Respects College Schedule hard blocks and preserves OS rotation cursors.
 */

import type {
  StudyPlanTask,
  StudyPlanTaskPriority,
  StudyTopic,
} from '../../../types/study.ts';
import {
  evaluateCollegeAvailability,
  resolveCollegeDaySchedule,
  type ClassType,
  type CollegeScheduleConfig,
  type ResolvedCollegeBlock,
} from './collegeScheduleEngine.ts';
import type { FreeTimeWindow } from './calendarMissionAllocator.ts';

/* ─── Types ────────────────────────────────────────────────────────────────── */

export type ClassOutcomeStatus =
  | 'scheduled'
  | 'attended'
  | 'partially_attended'
  | 'absent'
  | 'cancelled';

export type FollowUpKind =
  | 'lecture_notes'
  | 'topic_revision'
  | 'homework'
  | 'assignment'
  | 'lab_report';

export type HomeworkStatus = 'pending' | 'active' | 'completed' | 'submitted';

export interface ClassSessionOutcomeRecord {
  /** Stable occurrence ID: `class_occ:${uid}:${dateStr}:${sourceBlockId}` */
  occurrenceId: string;
  /** Stable recurring timetable entry ID */
  recurringBlockId: string;
  dateStr: string;
  subjectName: string;
  subjectCode?: string;
  classType?: ClassType;
  startTime: string;
  endTime: string;
  status: ClassOutcomeStatus;
  notes?: string;
  recordedAt?: string;
  updatedAt: string;
  version: number;
}

export interface ClassFollowUpRecord {
  /** Stable ID: `followup:${occurrenceId}:${kind}:${slug}` */
  id: string;
  originatingOccurrenceId: string;
  recurringBlockId: string;
  dateStr: string;
  kind: FollowUpKind;
  title: string;
  description?: string;
  subjectCode?: string;
  subjectName: string;
  linkedTopicId?: string;
  estimatedMinutes: number;
  deadlineDate?: string;
  status: HomeworkStatus;
  approvedForStudyOs: boolean;
  studyPlanTaskId?: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface MissedClassRecoverySuggestion {
  id: string;
  occurrenceId: string;
  subjectName: string;
  subjectCode?: string;
  linkedTopicId: string;
  linkedTopicTitle: string;
  suggestedWindow: FreeTimeWindow | null;
  createsDuplicateTopic: false;
  autoMarksTopicComplete: false;
  reason: string;
}

export interface HomeworkDeadlineConflict {
  followUpId: string;
  title: string;
  deadlineDate: string;
  conflictType: 'college_exam_day' | 'workload_overload';
  reason: string;
}

export interface SubjectAcademicHistorySummary {
  subjectKey: string;
  subjectName: string;
  subjectCode?: string;
  attendedCount: number;
  partiallyAttendedCount: number;
  absentCount: number;
  cancelledCount: number;
  pendingFollowUps: number;
  completedOrSubmittedFollowUps: number;
}

export interface ClassOutcomeStoreState {
  uid: string;
  outcomes: Record<string, ClassSessionOutcomeRecord>;
  followUps: Record<string, ClassFollowUpRecord>;
  version: number;
  updatedAt: string;
}

/* ─── Identity Helpers ─────────────────────────────────────────────────────── */

export function buildClassOccurrenceId(
  uid: string,
  dateStr: string,
  recurringBlockId: string
): string {
  const cleanUid = (uid || 'guest').trim() || 'guest';
  return `class_occ:${cleanUid}:${dateStr}:${recurringBlockId}`;
}

function slugifyKey(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'item'
  );
}

export function buildFollowUpId(
  occurrenceId: string,
  kind: FollowUpKind,
  title: string
): string {
  return `followup:${occurrenceId}:${kind}:${slugifyKey(title)}`;
}

export function createEmptyClassOutcomeStore(uid = 'guest'): ClassOutcomeStoreState {
  return {
    uid: (uid || 'guest').trim() || 'guest',
    outcomes: {},
    followUps: {},
    version: 1,
    updatedAt: new Date(0).toISOString(),
  };
}

/* ─── Class Outcome Tracking ───────────────────────────────────────────────── */

export function getClassOutcomeStatus(
  store: ClassOutcomeStoreState,
  uid: string,
  dateStr: string,
  block: Pick<ResolvedCollegeBlock, 'sourceBlockId'>,
  isCancelledByException = false
): ClassOutcomeStatus {
  if (isCancelledByException) return 'cancelled';
  const occId = buildClassOccurrenceId(uid, dateStr, block.sourceBlockId);
  // Never automatically mark a class attended just because its scheduled time passed
  return store.outcomes[occId]?.status ?? 'scheduled';
}

export function recordClassOutcome(
  store: ClassOutcomeStoreState,
  input: {
    dateStr: string;
    recurringBlockId: string;
    subjectName: string;
    subjectCode?: string;
    classType?: ClassType;
    startTime: string;
    endTime: string;
    status: ClassOutcomeStatus;
    notes?: string;
    nowIso?: string;
  }
): { store: ClassOutcomeStoreState; record: ClassSessionOutcomeRecord } {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const occId = buildClassOccurrenceId(
    store.uid,
    input.dateStr,
    input.recurringBlockId
  );
  const existing = store.outcomes[occId];

  const record: ClassSessionOutcomeRecord = {
    occurrenceId: occId,
    recurringBlockId: input.recurringBlockId,
    dateStr: input.dateStr,
    subjectName: existing?.subjectName || input.subjectName,
    subjectCode: input.subjectCode ?? existing?.subjectCode,
    classType: input.classType ?? existing?.classType,
    startTime: existing?.startTime || input.startTime,
    endTime: existing?.endTime || input.endTime,
    status: input.status,
    notes: input.notes ?? existing?.notes,
    recordedAt: nowIso,
    updatedAt: nowIso,
    version: (existing?.version ?? 0) + 1,
  };

  return {
    record,
    store: {
      ...store,
      outcomes: {
        ...store.outcomes,
        [occId]: record,
      },
      version: store.version + 1,
      updatedAt: nowIso,
    },
  };
}

/* ─── Missed-Class Recovery ────────────────────────────────────────────────── */

export function suggestMissedClassRecovery(input: {
  outcome: ClassSessionOutcomeRecord;
  collegeConfig: CollegeScheduleConfig;
  studyTopics: readonly StudyTopic[];
  now?: Date;
  uid?: string;
}): MissedClassRecoverySuggestion[] {
  if (
    input.outcome.status !== 'absent' &&
    input.outcome.status !== 'partially_attended'
  ) {
    return [];
  }

  const now = input.now ?? new Date();
  const uid = input.uid ?? 'guest';
  const availability = evaluateCollegeAvailability(input.collegeConfig, now, uid);

  const matchingTopics = input.studyTopics
    .filter(
      (t) =>
        !t.deletedAt &&
        (!input.outcome.subjectCode || t.subjectCode === input.outcome.subjectCode)
    )
    .sort(
      (a, b) =>
        (a.rowIndex ?? Number.MAX_SAFE_INTEGER) -
          (b.rowIndex ?? Number.MAX_SAFE_INTEGER) || a.id.localeCompare(b.id)
    );

  const target = matchingTopics.find((t) => !t.theory || !t.practice) ?? matchingTopics[0];
  if (!target) return [];

  const window = availability.freeWindowsToday[0] ?? null;
  const label =
    input.outcome.status === 'absent' ? 'missed class' : 'partially attended class';

  return [
    {
      id: `recovery:${input.outcome.occurrenceId}:${target.id}`,
      occurrenceId: input.outcome.occurrenceId,
      subjectName: input.outcome.subjectName,
      subjectCode: input.outcome.subjectCode ?? target.subjectCode,
      linkedTopicId: target.id,
      linkedTopicTitle: `${target.topic}${target.subtopic ? ` — ${target.subtopic}` : ''}`,
      suggestedWindow: window,
      createsDuplicateTopic: false,
      autoMarksTopicComplete: false,
      reason: `Optional recovery for ${label} (${input.outcome.subjectName} on ${input.outcome.dateStr}): review existing Study OS topic "${target.topic}".`,
    },
  ];
}

/* ─── Lecture Follow-up & Homework Management ──────────────────────────────── */

export function createClassFollowUp(
  store: ClassOutcomeStoreState,
  input: {
    occurrenceId: string;
    recurringBlockId: string;
    dateStr: string;
    kind: FollowUpKind;
    title: string;
    description?: string;
    subjectCode?: string;
    subjectName: string;
    linkedTopicId?: string;
    estimatedMinutes?: number;
    deadlineDate?: string;
    nowIso?: string;
  }
): {
  store: ClassOutcomeStoreState;
  followUp: ClassFollowUpRecord;
  duplicatePrevented: boolean;
} {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const id = buildFollowUpId(input.occurrenceId, input.kind, input.title);
  const existing = store.followUps[id];

  if (existing) {
    return {
      store,
      followUp: existing,
      duplicatePrevented: true,
    };
  }

  const followUp: ClassFollowUpRecord = {
    id,
    originatingOccurrenceId: input.occurrenceId,
    recurringBlockId: input.recurringBlockId,
    dateStr: input.dateStr,
    kind: input.kind,
    title: input.title.trim(),
    description: input.description?.trim() || undefined,
    subjectCode: input.subjectCode,
    subjectName: input.subjectName,
    linkedTopicId: input.linkedTopicId,
    estimatedMinutes: Math.max(5, Math.round(input.estimatedMinutes ?? 25)),
    deadlineDate: input.deadlineDate || undefined,
    status: 'pending',
    approvedForStudyOs: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    version: 1,
  };

  return {
    duplicatePrevented: false,
    followUp,
    store: {
      ...store,
      followUps: {
        ...store.followUps,
        [id]: followUp,
      },
      version: store.version + 1,
      updatedAt: nowIso,
    },
  };
}

export function updateFollowUpStatus(
  store: ClassOutcomeStoreState,
  followUpId: string,
  status: HomeworkStatus,
  nowIso = new Date().toISOString()
): ClassOutcomeStoreState {
  const existing = store.followUps[followUpId];
  if (!existing) return store;

  return {
    ...store,
    followUps: {
      ...store.followUps,
      [followUpId]: {
        ...existing,
        status,
        updatedAt: nowIso,
        version: existing.version + 1,
      },
    },
    version: store.version + 1,
    updatedAt: nowIso,
  };
}

export function detectHomeworkDeadlineConflicts(input: {
  store: ClassOutcomeStoreState;
  collegeConfig: CollegeScheduleConfig;
  dailyWorkloadLimitMinutes?: number;
}): HomeworkDeadlineConflict[] {
  const conflicts: HomeworkDeadlineConflict[] = [];
  const limit = input.dailyWorkloadLimitMinutes ?? 180;
  const minutesByDeadline = new Map<string, number>();

  const pendingWithDeadline = Object.values(input.store.followUps).filter(
    (f) =>
      f.deadlineDate &&
      (f.status === 'pending' || f.status === 'active')
  );

  for (const item of pendingWithDeadline) {
    const deadline = item.deadlineDate as string;
    minutesByDeadline.set(
      deadline,
      (minutesByDeadline.get(deadline) ?? 0) + item.estimatedMinutes
    );

    const day = resolveCollegeDaySchedule(
      input.collegeConfig,
      new Date(`${deadline}T12:00:00Z`),
      input.store.uid
    );
    if (day.isExamDay) {
      conflicts.push({
        followUpId: item.id,
        title: item.title,
        deadlineDate: deadline,
        conflictType: 'college_exam_day',
        reason: `Deadline ${deadline} for "${item.title}" falls on Exam Day (${day.examTitle || 'Exam Schedule'}).`,
      });
    }
  }

  for (const item of pendingWithDeadline) {
    const deadline = item.deadlineDate as string;
    const total = minutesByDeadline.get(deadline) ?? 0;
    if (total > limit) {
      conflicts.push({
        followUpId: item.id,
        title: item.title,
        deadlineDate: deadline,
        conflictType: 'workload_overload',
        reason: `Total follow-up workload on ${deadline} is ${total}m (exceeds ${limit}m limit).`,
      });
    }
  }

  return conflicts;
}

/* ─── Mission Engine & Study OS Conversion (Explicit Approval Only) ─────────── */

export async function approveFollowUpToStudyPlanTask(input: {
  store: ClassOutcomeStoreState;
  followUpId: string;
  approvedByUser: boolean;
  collegeConfig: CollegeScheduleConfig;
  saveStudyPlanTask: (task: Partial<StudyPlanTask>) => Promise<StudyPlanTask | void>;
  priority?: StudyPlanTaskPriority;
  now?: Date;
}): Promise<{
  store: ClassOutcomeStoreState;
  created: boolean;
  studyPlanTaskId: string | null;
  reason: string;
}> {
  if (!input.approvedByUser) {
    return {
      store: input.store,
      created: false,
      studyPlanTaskId: null,
      reason: 'User approval is required before creating a Study OS task.',
    };
  }

  const followUp = input.store.followUps[input.followUpId];
  if (!followUp) {
    return {
      store: input.store,
      created: false,
      studyPlanTaskId: null,
      reason: 'Follow-up record not found.',
    };
  }

  if (followUp.studyPlanTaskId) {
    return {
      store: input.store,
      created: false,
      studyPlanTaskId: followUp.studyPlanTaskId,
      reason: 'Study OS task already linked; duplicate creation prevented.',
    };
  }

  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const availability = evaluateCollegeAvailability(
    input.collegeConfig,
    now,
    input.store.uid
  );

  // Schedule strictly outside college hard blocks
  const scheduledDate = followUp.deadlineDate || availability.dateStr;
  const firstFreeWindow = availability.freeWindowsToday[0] ?? null;

  const taskId = `spt_${slugifyKey(followUp.id)}`;
  const payload: Partial<StudyPlanTask> = {
    id: taskId,
    userId: input.store.uid,
    planId: `class_followup_${followUp.subjectCode || 'general'}`,
    subjectId: followUp.subjectCode ?? null,
    topicId: followUp.linkedTopicId ?? null,
    title: followUp.title,
    description:
      followUp.description ||
      `Class follow-up (${followUp.kind.replace('_', ' ')}) from ${followUp.subjectName} (${followUp.dateStr})`,
    scheduledDate,
    startTime: null,
    endTime: null,
    estimatedMinutes: followUp.estimatedMinutes,
    actualMinutes: 0,
    priority: input.priority ?? 'medium',
    status: 'pending',
    completedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    deletedAt: null,
  };

  if (firstFreeWindow && scheduledDate === availability.dateStr) {
    const h = String(Math.floor(firstFreeWindow.startMinute / 60)).padStart(2, '0');
    const m = String(firstFreeWindow.startMinute % 60).padStart(2, '0');
    payload.startTime = `${h}:${m}`;
  }

  const saved = await input.saveStudyPlanTask(payload);
  const resolvedId = (saved && 'id' in saved ? saved.id : undefined) || taskId;

  const nextStore: ClassOutcomeStoreState = {
    ...input.store,
    followUps: {
      ...input.store.followUps,
      [followUp.id]: {
        ...followUp,
        approvedForStudyOs: true,
        studyPlanTaskId: resolvedId,
        updatedAt: nowIso,
        version: followUp.version + 1,
      },
    },
    version: input.store.version + 1,
    updatedAt: nowIso,
  };

  return {
    store: nextStore,
    created: true,
    studyPlanTaskId: resolvedId,
    reason: availability.isCollegeModeActive
      ? `Created Study OS task outside active college block (scheduled for ${scheduledDate}).`
      : `Created Study OS task "${followUp.title}" for ${scheduledDate}.`,
  };
}

/* ─── Subject-Wise Academic History ────────────────────────────────────────── */

export function buildSubjectAcademicHistory(
  store: ClassOutcomeStoreState
): SubjectAcademicHistorySummary[] {
  const map = new Map<string, SubjectAcademicHistorySummary>();

  const ensure = (name: string, code?: string) => {
    const key = (code || name).toLowerCase();
    const existing = map.get(key) ?? {
      subjectKey: key,
      subjectName: name,
      subjectCode: code,
      attendedCount: 0,
      partiallyAttendedCount: 0,
      absentCount: 0,
      cancelledCount: 0,
      pendingFollowUps: 0,
      completedOrSubmittedFollowUps: 0,
    };
    map.set(key, existing);
    return existing;
  };

  for (const out of Object.values(store.outcomes)) {
    const entry = ensure(out.subjectName, out.subjectCode);
    if (out.status === 'attended') entry.attendedCount += 1;
    else if (out.status === 'partially_attended') entry.partiallyAttendedCount += 1;
    else if (out.status === 'absent') entry.absentCount += 1;
    else if (out.status === 'cancelled') entry.cancelledCount += 1;
  }

  for (const f of Object.values(store.followUps)) {
    const entry = ensure(f.subjectName, f.subjectCode);
    if (f.status === 'completed' || f.status === 'submitted') {
      entry.completedOrSubmittedFollowUps += 1;
    } else {
      entry.pendingFollowUps += 1;
    }
  }

  return Array.from(map.values()).sort((a, b) =>
    a.subjectName.localeCompare(b.subjectName)
  );
}

/* ─── Local Persistence & Merge Helpers (Local-Only Storage) ────────────────── */
/**
 * Note: loadClassOutcomeStore / saveClassOutcomeStore persist to browser localStorage only.
 * mergeClassOutcomeStores provides deterministic conflict resolution when bridged by a sync layer.
 */

const OUTCOME_STORAGE_PREFIX = 'focusflow:class_outcomes:';

export function getClassOutcomeStorageKey(uid?: string | null): string {
  return `${OUTCOME_STORAGE_PREFIX}${(uid || 'guest').trim() || 'guest'}`;
}

export function loadClassOutcomeStore(uid?: string | null): ClassOutcomeStoreState {
  const cleanUid = (uid || 'guest').trim() || 'guest';
  if (typeof localStorage === 'undefined') {
    return createEmptyClassOutcomeStore(cleanUid);
  }
  try {
    const raw = localStorage.getItem(getClassOutcomeStorageKey(cleanUid));
    if (!raw) return createEmptyClassOutcomeStore(cleanUid);
    const parsed = JSON.parse(raw) as Partial<ClassOutcomeStoreState>;
    return {
      uid: cleanUid,
      outcomes: parsed.outcomes && typeof parsed.outcomes === 'object' ? parsed.outcomes : {},
      followUps: parsed.followUps && typeof parsed.followUps === 'object' ? parsed.followUps : {},
      version: typeof parsed.version === 'number' ? parsed.version : 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
    };
  } catch {
    return createEmptyClassOutcomeStore(cleanUid);
  }
}

export function saveClassOutcomeStore(
  uid: string | null | undefined,
  store: ClassOutcomeStoreState
): ClassOutcomeStoreState {
  const cleanUid = (uid || store.uid || 'guest').trim() || 'guest';
  const normalized: ClassOutcomeStoreState = {
    ...store,
    uid: cleanUid,
  };
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(
        getClassOutcomeStorageKey(cleanUid),
        JSON.stringify(normalized)
      );
    } catch {
      // Ignore quota errors
    }
  }
  return normalized;
}

export function mergeClassOutcomeStores(
  local: ClassOutcomeStoreState,
  incoming: ClassOutcomeStoreState
): ClassOutcomeStoreState {
  const mergedOutcomes: Record<string, ClassSessionOutcomeRecord> = {
    ...local.outcomes,
  };
  for (const [id, inc] of Object.entries(incoming.outcomes)) {
    const cur = mergedOutcomes[id];
    if (
      !cur ||
      inc.version > cur.version ||
      (inc.version === cur.version &&
        (Date.parse(inc.updatedAt) || 0) >= (Date.parse(cur.updatedAt) || 0))
    ) {
      mergedOutcomes[id] = inc;
    }
  }

  const mergedFollowUps: Record<string, ClassFollowUpRecord> = {
    ...local.followUps,
  };
  for (const [id, inc] of Object.entries(incoming.followUps)) {
    const cur = mergedFollowUps[id];
    if (
      !cur ||
      inc.version > cur.version ||
      (inc.version === cur.version &&
        (Date.parse(inc.updatedAt) || 0) >= (Date.parse(cur.updatedAt) || 0))
    ) {
      mergedFollowUps[id] = inc;
    }
  }

  return {
    uid: local.uid || incoming.uid,
    outcomes: mergedOutcomes,
    followUps: mergedFollowUps,
    version: Math.max(local.version, incoming.version),
    updatedAt:
      (Date.parse(incoming.updatedAt) || 0) >= (Date.parse(local.updatedAt) || 0)
        ? incoming.updatedAt
        : local.updatedAt,
  };
}
