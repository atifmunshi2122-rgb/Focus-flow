import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { validateStudyExportPayload } from '../src/lib/studyIntelligence.ts';
import { restoreStudyWorkspaceWithCheckpoint } from '../src/lib/studyRestoreEngine.ts';
import type { StudyExportPayload } from '../src/types/study.ts';

test('#20: validateStudyExportPayload rejects unsupported versions, malformed collections, and items missing required fields', () => {
  // Unsupported version
  assert.equal(
    validateStudyExportPayload({ version: 99, userId: 'u1', subjects: [] }),
    null
  );
  // Empty userId
  assert.equal(
    validateStudyExportPayload({ version: 1, userId: '   ', subjects: [] }),
    null
  );
  // Non-array collection field
  assert.equal(
    validateStudyExportPayload({ version: 1, userId: 'u1', topics: 'corrupted' }),
    null
  );
  // Array item missing id or required domain field
  assert.equal(
    validateStudyExportPayload({ version: 1, userId: 'u1', subjects: [{ code: 'CS101' }] }),
    null
  );
  assert.equal(
    validateStudyExportPayload({ version: 1, userId: 'u1', subjects: [{ id: 's1' }] }),
    null
  );
  assert.equal(
    validateStudyExportPayload({ version: 1, userId: 'u1', flashcards: [{ id: 'f1', question: 'Q' }] }),
    null
  );
});

test('#21: restoreStudyWorkspaceWithCheckpoint tracks progress and resumes without re-saving completed items after partial failure', async () => {
  const payload: StudyExportPayload = {
    version: 1,
    exportedAt: '2027-01-01T00:00:00.000Z',
    userId: 'u1',
    subjects: [
      {
        id: 'subj_1',
        userId: 'u1',
        code: 'CS101',
        name: 'CS',
        tierId: 'tier1_sem3',
        totalSubtopics: 0,
        completedSubtopics: 0,
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
    ],
    topics: [
      {
        id: 'top_1',
        userId: 'u1',
        subjectCode: 'CS101',
        unit: 'U1',
        topic: 'Algorithms',
        subtopic: 'Sorting',
        priority: 'High',
        theory: false,
        practice: false,
        pyq: false,
        revisionCount: 0,
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
      {
        id: 'top_2',
        userId: 'u1',
        subjectCode: 'CS101',
        unit: 'U2',
        topic: 'Graphs',
        subtopic: 'BFS',
        priority: 'Medium',
        theory: false,
        practice: false,
        pyq: false,
        revisionCount: 0,
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
    ],
    revisions: [],
    mistakes: [],
    goals: [],
    plans: [],
    planTasks: [],
    resources: [],
    exams: [],
    notes: [],
    flashcards: [],
    quizzes: [],
  };

  const savedCalls: string[] = [];
  let failOnce = true;

  const makeSavers = () => ({
    saveStudySubject: async (s: { id: string }) => {
      savedCalls.push(`subjects:${s.id}`);
    },
    saveStudyTopic: async (t: { id: string }) => {
      if (t.id === 'top_2' && failOnce) {
        failOnce = false;
        throw new Error('Network blip');
      }
      savedCalls.push(`topics:${t.id}`);
    },
    saveStudyRevision: async () => {},
    saveStudyMistake: async () => {},
    saveStudyGoal: async () => {},
    saveStudyPlan: async () => {},
    saveStudyPlanTask: async () => {},
    saveStudyResource: async () => {},
    saveStudyExam: async () => {},
    saveStudyNote: async () => {},
    saveStudyFlashcard: async () => {},
    saveStudyQuiz: async () => {},
  });

  const firstAttempt = await restoreStudyWorkspaceWithCheckpoint({
    payload,
    savers: makeSavers(),
  });

  assert.equal(firstAttempt.ok, false);
  assert.equal(firstAttempt.completedCount, 2);
  assert.equal(firstAttempt.totalCount, 3);
  assert.deepEqual(savedCalls, ['subjects:subj_1', 'topics:top_1']);

  // Resume from checkpoint: must NOT re-save subj_1 or top_1, only top_2
  const retryAttempt = await restoreStudyWorkspaceWithCheckpoint({
    payload,
    completedKeys: firstAttempt.completedKeys,
    savers: makeSavers(),
  });

  assert.equal(retryAttempt.ok, true);
  assert.equal(retryAttempt.completedCount, 3);
  assert.equal(retryAttempt.totalCount, 3);
  assert.deepEqual(savedCalls, ['subjects:subj_1', 'topics:top_1', 'topics:top_2']);
});

test('#18, #19, #22: Social account switch resets DM/profile, Quiz requires all answers, QuickCapture traps Tab focus', () => {
  const social = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/social/SocialHubView.tsx'),
    'utf8'
  );
  assert.match(social, /setDmTarget\(null\);[\s\S]*?setSelectedProfile\(null\);/);

  const quizModal = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/study/TakeStudyQuizModal.tsx'),
    'utf8'
  );
  assert.match(quizModal, /Object\.keys\(selectedAnswers\)\.length\s*<\s*quiz\.questions\.length/);

  const quickCapture = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/common/QuickCaptureDrawer.tsx'),
    'utf8'
  );
  assert.match(quickCapture, /previousFocusRef\.current/);
  assert.match(quickCapture, /e\.key === 'Tab'/);
});
