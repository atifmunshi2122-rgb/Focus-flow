import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUnifiedMemoryStore,
  upsertProceduralMemory,
  recordProcedureExecutionSuccess,
  lifecycleProceduralMemory,
  createProspectiveMemory,
  evaluateProspectiveTriggers,
  transitionProspectiveState,
  createTypedRelationship,
  updateTypedRelationship,
  deleteTypedRelationship,
  registerReferenceMemory,
  verifyReferenceAvailability,
  updateReferenceMemory,
  retrieveUnifiedSessionContext,
  setPersonalBoundary,
  recordSuccessEvidence,
  buildErrorFingerprint,
  recordDecisionContext,
} from '../src/features/unifiedMemory/index.ts';

test('1. Procedural Memory distinguishes origin, preserves version history, and requires >1 success for proven_effective', () => {
  const store = createUnifiedMemoryStore('proc_u1');
  const v1 = upsertProceduralMemory(store, {
    title: 'Physics Derivation Workflow',
    category: 'learning_process',
    origin: 'user_defined',
    steps: ['List knowns', 'Draw free-body diagram', 'Solve symbolically'],
    relatedTopicOrProject: 'mechanics',
    provenance: 'user_editor',
  });
  assert.equal(v1.currentVersion, 1);
  assert.equal(v1.origin, 'user_defined');
  assert.equal(v1.effectivenessStatus, 'unverified');

  // Single success does not prove universal effectiveness
  recordProcedureExecutionSuccess(store, v1.procedureId, 'run_1');
  assert.equal(v1.effectivenessStatus, 'single_success');

  // Edit preserves version history
  const v2 = upsertProceduralMemory(store, {
    procedureId: v1.procedureId,
    title: 'Physics Derivation Workflow',
    category: 'learning_process',
    origin: 'user_defined',
    steps: ['List knowns', 'Draw FBD', 'Check units', 'Solve symbolically'],
    provenance: 'user_editor',
    changeNote: 'Added unit check step',
  });
  assert.equal(v2.currentVersion, 2);
  assert.equal(v2.versionHistory.length, 2);

  recordProcedureExecutionSuccess(store, v1.procedureId, 'run_2');
  assert.equal(v2.effectivenessStatus, 'proven_effective');
});

test('2. Procedural Memory supports archive, delete tombstone, and restore without auto-expiring', () => {
  const store = createUnifiedMemoryStore('proc_u2');
  const proc = upsertProceduralMemory(store, {
    title: 'Weekly Review Checklist',
    category: 'user_workflow',
    origin: 'inferred',
    steps: ['Review inbox', 'Plan top 3 goals'],
    provenance: 'workflow_observer',
  });
  lifecycleProceduralMemory(store, proc.procedureId, 'archive');
  assert.equal(proc.status, 'archived');

  lifecycleProceduralMemory(store, proc.procedureId, 'restore');
  assert.equal(proc.status, 'active');

  lifecycleProceduralMemory(store, proc.procedureId, 'delete');
  assert.equal(proc.status, 'deleted');
  assert.ok(store.deletedTombstones?.[proc.procedureId]);
});

test('3. Prospective Memory requires trigger/review policy, deduplicates, and preserves Task/Calendar IDs', () => {
  const store = createUnifiedMemoryStore('prosp_u1');
  assert.throws(() => {
    createProspectiveMemory(store, {
      intention: 'Missing trigger',
      triggerKind: 'time_based',
      triggerCondition: '',
      provenance: 'user',
    });
  });

  const p1 = createProspectiveMemory(store, {
    intention: 'Follow up with lab partner on report',
    triggerKind: 'follow_up',
    triggerCondition: 'after_lab_session',
    dueAtIso: '2026-12-28T16:00:00.000Z',
    sourceTaskId: 'task_901',
    calendarEventId: 'cal_44',
    provenance: 'task_os',
  });
  const p2 = createProspectiveMemory(store, {
    intention: 'Follow up with lab partner on report',
    triggerKind: 'follow_up',
    triggerCondition: 'after_lab_session',
    sourceTaskId: 'task_901',
    provenance: 'task_os',
  });
  assert.equal(p1.prospectiveId, p2.prospectiveId);
  assert.equal(p1.sourceTaskId, 'task_901');
  assert.equal(p1.calendarEventId, 'cal_44');
});

test('4. Prospective Memory respects DND boundaries, handles expiration, and transitions states', () => {
  const store = createUnifiedMemoryStore('prosp_u2');
  setPersonalBoundary(store, {
    kind: 'dnd_period',
    label: 'Quiet Hours',
    rule: 'No reminders 22:00-07:00',
    hardBoundary: true,
    startHour: 22,
    endHour: 7,
  });

  const activeIntention = createProspectiveMemory(store, {
    intention: 'Review flashcards',
    triggerKind: 'time_based',
    triggerCondition: 'evening_review',
    dueAtIso: '2026-12-28T18:00:00.000Z',
    provenance: 'study_os',
  });
  const expiringIntention = createProspectiveMemory(store, {
    intention: 'Submit optional form',
    triggerKind: 'time_based',
    triggerCondition: 'deadline',
    dueAtIso: '2026-12-28T12:00:00.000Z',
    expiresAtIso: '2026-12-28T15:00:00.000Z',
    provenance: 'task_os',
  });

  // Blocked during DND hour 23 (but expired item still transitions to expired)
  const blocked = evaluateProspectiveTriggers(store, {
    nowIso: '2026-12-28T23:00:00.000Z',
    hour: 23,
  });
  assert.equal(blocked.length, 0);
  assert.equal(expiringIntention.state, 'expired');
  assert.equal(activeIntention.state, 'pending');

  // Fires during allowed hour 19
  const fired = evaluateProspectiveTriggers(store, {
    nowIso: '2026-12-28T19:00:00.000Z',
    hour: 19,
  });
  assert.equal(fired.length, 1);
  assert.equal(activeIntention.state, 'triggered');

  transitionProspectiveState(store, activeIntention.prospectiveId, 'completed');
  assert.equal(activeIntention.state, 'completed');
});

test('5. Relationship Memory rejects title-only links, detects duplicates/contradictions, and supports update/delete', () => {
  const store = createUnifiedMemoryStore('rel_u1');
  const titleOnly = createTypedRelationship(store, {
    sourceMemoryId: 'topic_1',
    targetMemoryId: 'note_1',
    relationshipType: 'resource_to_topic',
    sourceEvidence: 'Both have word Thermodynamics',
    provenance: 'auto',
    titleSimilarityOnly: true,
  });
  assert.equal(titleOnly.relationship, undefined);

  const created = createTypedRelationship(store, {
    sourceMemoryId: 'fp_1',
    targetMemoryId: 'strat_1',
    relationshipType: 'mistake_to_correction_strategy',
    sourceEvidence: 'Verified in rev_attempt_3',
    confidence: 0.85,
    provenance: 'mistake_engine',
  });
  assert.ok(created.relationship);

  const dup = createTypedRelationship(store, {
    sourceMemoryId: 'fp_1',
    targetMemoryId: 'strat_1',
    relationshipType: 'mistake_to_correction_strategy',
    sourceEvidence: 'Verified again',
    provenance: 'mistake_engine',
  });
  assert.equal(dup.duplicate, true);

  const contra = createTypedRelationship(store, {
    sourceMemoryId: 'fp_1',
    targetMemoryId: 'strat_1',
    relationshipType: 'correction_to_verified_success',
    sourceEvidence: 'Conflicting type on same pair',
    provenance: 'mistake_engine',
  });
  assert.equal(contra.contradictionDetected, true);

  const updated = updateTypedRelationship(store, created.relationship!.relationshipId, {
    confidence: 0.92,
  });
  assert.equal(updated?.confidence, 0.92);

  assert.equal(deleteTypedRelationship(store, created.relationship!.relationshipId), true);
  assert.equal(created.relationship!.status, 'deleted');
});

test('6. Relationship Memory bounds graph expansion at cap', () => {
  const store = createUnifiedMemoryStore('rel_u2');
  for (let i = 0; i < 260; i += 1) {
    createTypedRelationship(store, {
      sourceMemoryId: `src_${i}`,
      targetMemoryId: `tgt_${i}`,
      relationshipType: 'topic_to_learning_evidence',
      sourceEvidence: `ev_${i}`,
      provenance: 'test',
    });
  }
  const activeCount = Object.values(store.relationshipMemories ?? {}).filter(
    (r) => r.status === 'active'
  ).length;
  assert.ok(activeCount <= 250);
});

test('7. Reference Memory enforces ownership, deduplicates URLs, and handles unavailable resources', () => {
  const store = createUnifiedMemoryStore('ref_u1');
  assert.throws(() => {
    registerReferenceMemory(store, {
      ownerId: 'other_user',
      title: 'Unauthorized',
      sourceRefOrUrl: 'https://example.com/doc.pdf',
      resourceType: 'pdf',
      attribution: 'Unknown',
    });
  });

  const r1 = registerReferenceMemory(store, {
    ownerId: 'ref_u1',
    title: 'MIT Thermodynamics Lecture Notes',
    sourceRefOrUrl: 'https://ocw.mit.edu/thermo/',
    resourceType: 'pdf',
    relatedTopicOrProject: 'thermo',
    tags: ['physics', 'thermo'],
    attribution: 'MIT OCW',
    usefulnessScore: 5,
  });
  assert.equal(r1.duplicate, false);

  const r2 = registerReferenceMemory(store, {
    ownerId: 'ref_u1',
    title: 'MIT Thermodynamics Lecture Notes',
    sourceRefOrUrl: 'https://ocw.mit.edu/thermo',
    resourceType: 'pdf',
    tags: ['lectures'],
    attribution: 'MIT OCW',
  });
  assert.equal(r2.duplicate, true);
  assert.ok(r2.record.tags.includes('lectures'));

  verifyReferenceAvailability(store, r1.record.resourceId, false);
  assert.equal(r1.record.isAvailable, false);

  updateReferenceMemory(store, r1.record.resourceId, { userAnnotation: 'Link moved to archive' });
  assert.equal(r1.record.userAnnotation, 'Link moved to archive');
});

test('8. Unified Retrieval Integration returns bounded, context-specific memory combinations', () => {
  const store = createUnifiedMemoryStore('ret_u1');
  buildErrorFingerprint(store, {
    errorNature: 'conceptual',
    topicId: 'thermo',
    observedAnswer: 'dU = 0',
    rootCause: 'Isobaric vs isothermal confusion',
  });
  recordSuccessEvidence(store, {
    category: 'study_method',
    title: 'Thermo state table',
    strategyKey: 'thermo_state_table',
    evidenceRef: 'ev_1',
  });
  upsertProceduralMemory(store, {
    title: 'Thermo Problem Routine',
    category: 'learning_process',
    origin: 'user_defined',
    steps: ['Identify process type', 'Apply first law'],
    relatedTopicOrProject: 'thermo',
    provenance: 'user',
  });
  registerReferenceMemory(store, {
    ownerId: 'ret_u1',
    title: 'Thermo Formula Sheet',
    sourceRefOrUrl: 'https://example.com/thermo-sheet.pdf',
    resourceType: 'pdf',
    relatedTopicOrProject: 'thermo',
    attribution: 'Course Pack',
  });
  const unavailable = registerReferenceMemory(store, {
    ownerId: 'ret_u1',
    title: 'Broken Link',
    sourceRefOrUrl: 'https://example.com/broken.pdf',
    resourceType: 'pdf',
    relatedTopicOrProject: 'thermo',
    attribution: 'Old Site',
  });
  verifyReferenceAvailability(store, unavailable.record.resourceId, false);

  recordDecisionContext(store, {
    decision: 'Use TypeScript strict mode for FocusFlow',
    userRationale: 'Catch state bugs early',
    relatedGoalId: 'focusflow_v2',
  });
  createProspectiveMemory(store, {
    intention: 'Check midterm syllabus',
    triggerKind: 'review_date',
    triggerCondition: 'friday_evening',
    dueAtIso: '2026-12-29T18:00:00.000Z',
    sourceTaskId: 'task_midterm',
    provenance: 'study_os',
  });

  const studyCtx = retrieveUnifiedSessionContext(store, {
    sessionKind: 'study_session',
    topicOrProject: 'thermo',
    limit: 5,
  });
  assert.equal(studyCtx.mistakes.length, 1);
  assert.equal(studyCtx.successes.length, 1);
  assert.equal(studyCtx.procedural.length, 1);
  // Unavailable reference must not appear in active retrieved references
  assert.equal(studyCtx.references.length, 1);
  assert.equal(studyCtx.references[0].title, 'Thermo Formula Sheet');

  const projectCtx = retrieveUnifiedSessionContext(store, {
    sessionKind: 'project_session',
    topicOrProject: 'focusflow_v2',
    limit: 5,
  });
  assert.equal(projectCtx.decisions.length, 1);

  const reminderCtx = retrieveUnifiedSessionContext(store, {
    sessionKind: 'future_reminder',
    limit: 5,
  });
  assert.equal(reminderCtx.prospective.length, 1);
  assert.equal(reminderCtx.prospective[0].sourceTaskId, 'task_midterm');
});
