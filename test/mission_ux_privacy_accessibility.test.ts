import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { StudySubject, StudyTopic } from '../src/types/study.ts';
import type { DailyMission } from '../src/features/dailyMissionEngine/types/mission.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  createInitialRotationState,
  resolveSequentialRotation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import {
  buildUpcomingMissionPreview,
  buildUserFacingMissionExplanation,
  dedupeRecurringAcrossTimezoneShift,
  detectScheduledTimeConflicts,
  exportUserMissionData,
  formatMissionDateTime,
  maskSensitiveNotification,
  planMissionAccountDeletion,
  resolveEmptyOrRestState,
  resolveMissionWeekRange,
} from '../src/features/dailyMissionEngine/engine/missionUxAndPrivacy.ts';

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  const subj: StudySubject = {
    id: 'sub_CS101',
    userId: 'u_ux',
    code: 'CS101',
    name: 'CS101',
    tierId: 'tier1_sem3',
    totalSubtopics: 2,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  const topic: StudyTopic = {
    id: 't_ux1',
    userId: 'u_ux',
    subjectCode: 'CS101',
    unit: 'Unit 1',
    topic: 'Graphs',
    subtopic: 'BFS',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
  return {
    userId: 'u_ux',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    studySubjects: [subj],
    studyTopics: [topic],
    studyPlanTasks: [],
    studyRevisions: [],
    habits: [],
    healthObjectives: [],
    ...overrides,
  };
}

describe('Mission Engine UX, Privacy, Accessibility & Portability', () => {
  it('1. distinguishes Rest Day, All Complete, and Source Unavailable without inventing tasks', () => {
    const emptyRes = resolveSequentialRotation({
      currentState: createInitialRotationState('u_ux', '2026-12-28'),
      sources: makeSources({ studyTopics: [] }),
    });
    const restView = resolveEmptyOrRestState({ resolution: emptyRes, isRestDay: true });
    assert.equal(restView?.kind, 'rest_day');
    assert.equal(restView?.isSystemError, false);

    const allDoneView = resolveEmptyOrRestState({ resolution: emptyRes, isRestDay: false });
    assert.equal(allDoneView?.kind, 'all_complete');
    assert.equal(allDoneView?.isSystemError, false);

    // System failure must NEVER be shown as a Rest Day
    const staleRes = resolveSequentialRotation({
      currentState: createInitialRotationState('u_ux', '2026-12-28'),
      sources: makeSources({ isSourceDataStale: true }),
    });
    const failView = resolveEmptyOrRestState({ resolution: staleRes, isRestDay: true });
    assert.equal(failView?.kind, 'source_unavailable');
    assert.equal(failView?.isSystemError, true);
  });

  it('2. previews upcoming missions without mutating cursor, completion state, or rewards', () => {
    const initial = createInitialRotationState('u_ux', '2026-12-28');
    const snapshotBefore = JSON.stringify(initial);
    const preview = buildUpcomingMissionPreview({
      currentState: initial,
      sources: makeSources(),
    });
    assert.ok(preview.previewItem);
    assert.equal(preview.previewItem.isCommitted, false);
    assert.equal(preview.previewItem.badgeLabel, 'Preview (Not Committed)');
    assert.equal(JSON.stringify(initial), snapshotBefore);
  });

  it('3. detects overlapping scheduled time slots and suggests non-overlapping alternatives without moving tasks', () => {
    const conflicts = detectScheduledTimeConflicts([
      { id: 'slot_study', sourceOs: 'study', startTime: '09:00', endTime: '10:00' },
      { id: 'slot_health', sourceOs: 'health', startTime: '09:30', endTime: '10:15' },
    ]);
    assert.equal(conflicts.length, 1);
    assert.deepEqual(conflicts[0].affectedOsModules, ['study', 'health']);
    assert.equal(conflicts[0].overlapRangeLabel, '09:30–10:00');
    assert.ok(conflicts[0].suggestedAlternatives.length >= 1);
  });

  it('4. masks sensitive task descriptions and Health OS details for lock-screen notifications', () => {
    const healthNotif = maskSensitiveNotification(
      {
        dedupeKey: 'k1',
        kind: 'overdue',
        title: 'Medication check',
        description: 'Take 50mg prescription dose',
        missionId: 'health_objective:hl_1',
      },
      { hideSensitiveDescriptions: true, maskHealthDetails: true, sourceCategory: 'health' }
    );
    assert.equal(healthNotif.title, 'Scheduled Wellness Check-In');
    assert.equal(healthNotif.description.includes('50mg'), false);

    const studyNotif = maskSensitiveNotification(
      {
        dedupeKey: 'k2',
        kind: 'critical_deadline',
        title: 'Assignment Due',
        description: 'Private thesis notes',
        missionId: 'study_plan_task:pt_1',
      },
      { hideSensitiveDescriptions: true, maskHealthDetails: true }
    );
    assert.equal(studyNotif.title, 'Assignment Due');
    assert.equal(studyNotif.description, 'Details hidden for lock-screen privacy.');
  });

  it('5. verifies accessibility landmarks, reduced-motion, and non-color indicators in SequentialRotationCard', () => {
    const cardSource = readFileSync(
      new URL(
        '../src/features/dailyMissionEngine/components/SequentialRotationCard.tsx',
        import.meta.url
      ),
      'utf8'
    );
    assert.equal(cardSource.includes('motion-reduce:animate-none'), true);
    assert.equal(cardSource.includes('role="alert"'), true);
    assert.equal(cardSource.includes('role="status"'), true);
    assert.equal(cardSource.includes('aria-live='), true);
    assert.equal(cardSource.includes('aria-label='), true);
  });

  it('6. handles locale formatting, configurable week-start, and timezone shifts without duplicate occurrences', () => {
    const formatted = formatMissionDateTime({
      dateOrIso: '2026-12-28',
      locale: 'en-GB',
      timezone: 'Europe/London',
    });
    assert.ok(formatted.includes('2026'));

    const monWeek = resolveMissionWeekRange({ todayStr: '2026-12-30', weekStartDay: 1 });
    const sunWeek = resolveMissionWeekRange({ todayStr: '2026-12-30', weekStartDay: 0 });
    assert.notEqual(monWeek.start, sunWeek.start);

    const shiftCheck = dedupeRecurringAcrossTimezoneShift({
      sourceOs: 'habit',
      sourceRecordId: 'h1',
      previousDateStr: '2026-12-27',
      newDateStr: '2026-12-28',
      completedOccurrences: { 'habit:h1:2026-12-27': '2026-12-27T23:50:00.000Z' },
    });
    assert.equal(shiftCheck.alreadyCompletedOnShift, true);
    assert.equal(shiftCheck.matchedKey, 'habit:h1:2026-12-27');
  });

  it('7. enforces authorized data export and scoped account deletion plans', () => {
    const state = {
      ...createInitialRotationState('u_ux', '2026-12-28'),
      completedOccurrences: { 'study:t_ux1:topic_stage:theory': '2026-12-28T08:00:00.000Z' },
    };

    const denied = exportUserMissionData({
      authenticatedUserId: 'u_other',
      requestedUserId: 'u_ux',
      state,
    });
    assert.equal(denied.ok, false);

    const allowed = exportUserMissionData({
      authenticatedUserId: 'u_ux',
      requestedUserId: 'u_ux',
      state,
    });
    assert.equal(allowed.ok, true);
    if (allowed.ok) {
      assert.equal(allowed.bundle.ownerUserId, 'u_ux');
      assert.equal(allowed.bundle.historyCount, 1);
    }

    const delPlan = planMissionAccountDeletion('u_ux');
    assert.deepEqual(delPlan.firestoreDocPaths, ['users/u_ux/settings/daily_mission_rotation']);
    assert.equal(delPlan.preservesSharedRecords, true);
  });

  it('8. builds transparent user-facing mission explanations', () => {
    const mission: DailyMission = {
      missionId: 'study_topic:t_ux1',
      sourceType: 'study_topic',
      sourceId: 't_ux1',
      sourceSubId: null,
      userId: 'u_ux',
      title: 'Graphs: BFS',
      description: 'Core traversal',
      category: 'study',
      priority: 'P1',
      priorityRank: 1,
      importanceScore: 20,
      status: 'pending',
      isRecurring: false,
      scheduledDate: '2026-12-28',
      dueDate: '2026-12-29',
      isOverdue: false,
      isDueToday: false,
      isImportant: true,
      estimatedMinutes: 35,
      progress: { current: 0, target: 1, percent: 0 },
      completionAction: {
        kind: 'complete_study_topic_stage',
        sourceId: 't_ux1',
        sourceSubId: null,
        canQuickComplete: true,
        label: 'Complete',
      },
      navigationTarget: { tab: 'study' },
      rewardReference: null,
      completedAt: null,
      createdAt: '2026-12-28T08:00:00.000Z',
      updatedAt: '2026-12-28T08:00:00.000Z',
    };

    const exp = buildUserFacingMissionExplanation({
      mission,
      whySelected: 'Supports falling-behind Study goal',
    });
    assert.equal(exp.owningOs, 'study_topic');
    assert.equal(exp.whySelected, 'Supports falling-behind Study goal');
    assert.equal(exp.dueDate, '2026-12-29');
    assert.equal(exp.estimatedDurationLabel, '35 min');
    assert.equal(exp.statusLabel, 'Ready');
    assert.ok(exp.nextUserAction.length > 0);
  });
});
