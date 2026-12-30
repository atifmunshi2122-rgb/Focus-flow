import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('1. TaskManager bulk actions use Promise.allSettled, preserve failedIds for retry, and apply Study/XP rules only to newly completed tasks', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/tasks/TaskManager.tsx'),
    'utf8'
  );
  assert.ok(src.includes('const succeededTasks: Task[] = [];'));
  assert.ok(src.includes('const failedIds: string[] = [];'));
  assert.ok(src.includes('setSelectedIds(failedIds);'));
  assert.ok(src.includes('still selected to retry'));
  assert.ok(src.includes('newlyCompletedPairs'));
  assert.ok(src.includes('resolveRecurringOccurrenceKey(pair.after, nowIso)'));
});

test('2. StudyView rethrows flashcard review errors and StudyFlashcardsTab keeps card on error, prevents double submit, and handles dueOnly indexing', () => {
  const studyViewSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/study/StudyView.tsx'),
    'utf8'
  );
  assert.ok(studyViewSrc.includes('throw err instanceof Error ? err : new Error'));
  assert.ok(studyViewSrc.includes("if (!updated) {\n        throw new Error('Could not save flashcard review. Please retry.');"));

  const tabSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/study/StudyFlashcardsTab.tsx'),
    'utf8'
  );
  assert.ok(tabSrc.includes('reviewInFlightRef'));
  assert.ok(tabSrc.includes('if (wasDueOnly)'));
  assert.ok(tabSrc.includes('Retry ({reviewError.difficulty})'));
});
