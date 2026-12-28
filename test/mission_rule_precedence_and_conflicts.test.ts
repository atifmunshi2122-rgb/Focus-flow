import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Habit } from '../src/types/index.ts';
import type { StudyExam, StudyPlanTask, StudySubject, StudyTopic } from '../src/types/study.ts';
import type { UserConfiguredObjective } from '../src/features/dailyMissionEngine/types/missionSource.types.ts';
import type { RotationSourceDataset } from '../src/features/dailyMissionEngine/types/sequentialRotation.types.ts';
import {
  completeRotationOccurrenceAndAdvance,
  createInitialRotationState,
  reopenRotationOccurrence,
  resolveSequentialRotation,
  selectManualRotationOverride,
  setOsParticipation,
} from '../src/features/dailyMissionEngine/engine/sequentialRotation.ts';
import { validateCanonicalMissionTransition } from '../src/features/dailyMissionEngine/engine/missionStateMachine.ts';
import { withRotationMutex } from '../src/features/dailyMissionEngine/services/sequentialRotationStore.ts';

function makeSubject(code: string): StudySubject {
  return {
    id: `sub_${code}`,
    userId: 'u_rule',
    code,
    name: code,
    tierId: 'tier1_sem3',
    totalSubtopics: 4,
    completedSubtopics: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

function makeTopic(
  id: string,
  subjectCode: string,
  rowIndex: number,
  overrides: Partial<StudyTopic> = {}
): StudyTopic {
  return {
    id,
    userId: 'u_rule',
    subjectCode,
    unit: 'Unit 1',
    topic: `Topic ${id}`,
    subtopic: 'Core',
    priority: 'Medium',
    theory: false,
    practice: false,
    pyq: false,
    revisionCount: 0,
    rowIndex,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeHabit(id: string, overrides: Partial<Habit> = {}): Habit {
  return {
    id,
    userId: 'u_rule',
    title: `Habit ${id}`,
    category: 'productivity',
    color: '#10b981',
    frequency: 'daily',
    targetDaysPerWeek: 7,
    completedDates: [],
    bestStreakDays: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeHealth(id: string, overrides: Partial<UserConfiguredObjective> = {}): UserConfiguredObjective {
  return {
    id,
    userId: 'u_rule',
    kind: 'health',
    title: `Health ${id}`,
    schedule: 'daily',
    estimatedMinutes: 20,
    completedDates: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSources(overrides: Partial<RotationSourceDataset> = {}): RotationSourceDataset {
  return {
    userId: 'u_rule',
    todayStr: '2026-12-28',
    timezone: 'Asia/Kolkata',
    nowIso: '2026-12-28T09:00:00.000Z',
    studySubjects: [makeSubject('CS101'), makeSubject('MA101')],
    studyTopics: [],
    studyPlanTasks: [],
    studyRevisions: [],
    studyGoals: [],
    studyExams: [],
    habits: [],
    healthObjectives: [],
    ...overrides,
  };
}

describe('Mission Engine Rule Precedence & Conflict Resolution', () => {
  it('1. Rule 2 > Rule 7: completed urgent task never beats a pending normal task', () => {
    const urgentDone: StudyPlanTask = {
      id: 'pt_urgent_done',
      userId: 'u_rule',
      planId: 'p1',
      subjectId: 'sub_CS101',
      topicId: null,
      title: 'Urgent Completed Task',
      description: '',
      scheduledDate: '2026-12-28',
      startTime: null,
      endTime: null,
      estimatedMinutes: 30,
      actualMinutes: 30,
      priority: 'high',
      status: 'completed',
      completedAt: '2026-12-28T07:00:00.000Z',
      createdAt: '2026-12-28T06:00:00.000Z',
      updatedAt: '2026-12-28T07:00:00.000Z',
      deletedAt: null,
    };
    const normalPending = makeTopic('t_normal', 'CS101', 1, { priority: 'Low' });

    const res = resolveSequentialRotation({
      currentState: createInitialRotationState('u_rule', '2026-12-28'),
      sources: makeSources({
        studyPlanTasks: [urgentDone],
        studyTopics: [normalPending],
      }),
    });
    assert.equal(res.activeMission?.sourceId, 't_normal');
  });

  it('2. Rule 4 > Rule 7: mandatory same-subject Study sequence beats approaching deadline on later topic', () => {
    const t1 = makeTopic('t_seq1', 'CS101', 1, { priority: 'Low' });
    const t2 = makeTopic('t_seq2', 'CS101', 2, { priority: 'High' });
    const exam: StudyExam = {
      id: 'ex_cs',
      userId: 'u_rule',
      title: 'CS Final',
      examType: 'final',
      subjectIds: ['CS101'],
      examDate: '2026-12-29',
      startTime: '09:00',
      durationMinutes: 120,
      totalMarks: 100,
      obtainedMarks: null,
      syllabusTopicIds: ['t_seq2'],
      preparationStatus: 'preparing',
      resultStatus: 'pending',
      notes: '',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      deletedAt: null,
    };

    const res = resolveSequentialRotation({
      currentState: createInitialRotationState('u_rule', '2026-12-28'),
      sources: makeSources({
        studyTopics: [t1, t2],
        studyExams: [exam],
        strictSequenceEnforcement: true,
      }),
    });
    assert.equal(res.activeMission?.sourceId, 't_seq1');
  });

  it('3. Rule 8 > Rule 9 & Rule 6 > Rule 8: urgent Health task waits for round-robin unless explicitly overridden', () => {
    const study1 = makeTopic('t_s1', 'CS101', 1, { priority: 'Low' });
    const habit1 = makeHabit('h_1');
    const urgentHealth = makeHealth('hl_urgent', { estimatedMinutes: 15 });

    const sources = makeSources({
      studyTopics: [study1],
      habits: [habit1],
      healthObjectives: [urgentHealth],
    });

    // Regular round-robin starts at Study (index 0)
    const r1 = resolveSequentialRotation({
      currentState: createInitialRotationState('u_rule', '2026-12-28'),
      sources,
    });
    assert.equal(r1.activeMission?.sourceType, 'study_topic');

    // Explicit user override (Rule 6) selects Health immediately while saving resumeOsIndex = 0
    const ovr = selectManualRotationOverride({
      currentState: r1.state,
      sources,
      sourceModule: 'health',
      sourceRecordId: 'hl_urgent',
      allowReplaceActiveLock: true,
    });
    assert.equal(ovr.activeMission?.sourceId, 'hl_urgent');
    assert.equal(ovr.state.activePointer?.resumeOsIndex, 0);
  });

  it('4. Manual override respects occupied mission slots unless explicit lock replacement is requested', () => {
    const s1 = makeTopic('t_s1', 'CS101', 1);
    const h1 = makeHabit('h_1');
    const sources = makeSources({ studyTopics: [s1], habits: [h1] });

    const r1 = resolveSequentialRotation({
      currentState: createInitialRotationState('u_rule', '2026-12-28'),
      sources,
    });
    assert.equal(r1.activeMission?.sourceId, 't_s1');

    // Occupied slot without allowReplaceActiveLock -> rejected cleanly
    const blocked = selectManualRotationOverride({
      currentState: r1.state,
      sources,
      sourceModule: 'habit',
      sourceRecordId: 'h_1',
      allowReplaceActiveLock: false,
    });
    assert.equal(blocked.changed, false);
    assert.equal(blocked.reason, 'blocked_by_active_lock');
    assert.equal(blocked.activeMission?.sourceId, 't_s1');
  });

  it('5. Reopened Study task preserves completion audit history and re-enters without duplication', () => {
    const t1 = makeTopic('t_reopen', 'CS101', 1);
    const sources = makeSources({ studyTopics: [t1] });
    const r1 = resolveSequentialRotation({
      currentState: createInitialRotationState('u_rule', '2026-12-28'),
      sources,
    });

    const completed = completeRotationOccurrenceAndAdvance({
      currentState: r1.state,
      sources: makeSources({ studyTopics: [{ ...t1, theory: true, practice: true, pyq: true }] }),
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sourceConfirmedCompleted: true,
    });
    assert.ok(completed.state.completedOccurrences[r1.state.activePointer!.canonicalKey]);

    const reopened = reopenRotationOccurrence({
      currentState: completed.state,
      canonicalKey: r1.state.activePointer!.canonicalKey,
      sources,
      sourceConfirmedReopened: true,
    });
    assert.equal(reopened.state.completedOccurrences[r1.state.activePointer!.canonicalKey], undefined);
    assert.equal(
      Boolean(
        reopened.state.lifecycleAuditLog?.some((e) => e.eventType === 'completion') &&
          reopened.state.lifecycleAuditLog?.some((e) => e.eventType === 'reopen')
      ),
      true
    );

    const r2 = resolveSequentialRotation({ currentState: reopened.state, sources });
    assert.equal(r2.activeMission?.sourceId, 't_reopen');
    assert.equal(r2.queues.study.filter((c) => c.identity.sourceRecordId === 't_reopen').length, 1);
  });

  it('6. Yesterday Habit occurrence completion never blocks today occurrence', () => {
    const hYesterdayDone = makeHabit('h_daily', {
      completedDates: ['2026-12-27'],
    });
    const res = resolveSequentialRotation({
      currentState: createInitialRotationState('u_rule', '2026-12-28'),
      sources: makeSources({ habits: [hYesterdayDone] }),
    });
    assert.equal(res.activeMission?.sourceId, 'h_daily');
    assert.equal(res.state.activePointer?.occurrenceKey, '2026-12-28');
  });

  it('7. Paused OS releases existing active mission without completing it and advances to next enabled OS', () => {
    const s1 = makeTopic('t_pause', 'CS101', 1);
    const h1 = makeHabit('h_next');
    const sources = makeSources({ studyTopics: [s1], habits: [h1] });

    const r1 = resolveSequentialRotation({
      currentState: createInitialRotationState('u_rule', '2026-12-28'),
      sources,
    });
    assert.equal(r1.activeMission?.sourceId, 't_pause');
    const savedStudyCursor = r1.state.osParticipation?.study.perOsSequenceCursor;

    const pausedStudy = setOsParticipation({
      currentState: r1.state,
      userId: 'u_rule',
      todayStr: '2026-12-28',
      os: 'study',
      enabled: false,
    });
    const r2 = resolveSequentialRotation({ currentState: pausedStudy, sources });
    assert.equal(r2.activeMission?.sourceId, 'h_next');
    assert.equal(Object.keys(r2.state.completedOccurrences).length, 0);
    assert.equal(r2.state.osParticipation?.study.perOsSequenceCursor, savedStudyCursor);
  });

  it('8. Empty queues across all three OS modules return null without inventing filler tasks', () => {
    const initial = createInitialRotationState('u_rule', '2026-12-28');
    const res = resolveSequentialRotation({
      currentState: initial,
      sources: makeSources(),
    });
    assert.equal(res.activeMission, null);
    assert.equal(res.state.activePointer, null);
    assert.equal(res.state.nextOsIndex, initial.nextOsIndex);
  });

  it('9. Concurrent conflicting assignment requests serialize cleanly with single active slot', async () => {
    const s1 = makeTopic('t_c1', 'CS101', 1);
    const h1 = makeHabit('h_c1');
    const sources = makeSources({ studyTopics: [s1], habits: [h1] });
    let sharedState = createInitialRotationState('u_rule', '2026-12-28');

    const [a, b] = await Promise.all([
      withRotationMutex('u_rule', async () => {
        const r = resolveSequentialRotation({ currentState: sharedState, sources, requestId: 'req_1' });
        sharedState = r.state;
        return r;
      }),
      withRotationMutex('u_rule', async () => {
        const r = resolveSequentialRotation({ currentState: sharedState, sources, requestId: 'req_2' });
        sharedState = r.state;
        return r;
      }),
    ]);

    assert.equal(a.activeMission?.sourceId, 't_c1');
    assert.equal(b.activeMission?.sourceId, 't_c1');
    assert.equal(b.reason, 'retained_active');
  });

  it('10. Canonical 13-state transition validator enforces actors, source confirmation, and cursor/reward flags', () => {
    const unconfirmedComplete = validateCanonicalMissionTransition({
      from: 'active',
      to: 'completed',
      actor: 'user',
      sourceConfirmed: false,
    });
    assert.equal(unconfirmedComplete.allowed, false);

    const confirmedComplete = validateCanonicalMissionTransition({
      from: 'active',
      to: 'completed',
      actor: 'source_os',
      sourceConfirmed: true,
    });
    assert.equal(confirmedComplete.allowed, true);
    assert.equal(confirmedComplete.canTriggerRewards, true);
    assert.equal(confirmedComplete.affectsCursor, true);

    const invalidSkipToCompleted = validateCanonicalMissionTransition({
      from: 'skipped',
      to: 'completed',
      actor: 'user',
      sourceConfirmed: true,
    });
    assert.equal(invalidSkipToCompleted.allowed, false);

    const invalidReopenWithoutSource = validateCanonicalMissionTransition({
      from: 'completed',
      to: 'reopened',
      actor: 'user',
      sourceConfirmed: false,
    });
    assert.equal(invalidReopenWithoutSource.allowed, false);
  });
});
