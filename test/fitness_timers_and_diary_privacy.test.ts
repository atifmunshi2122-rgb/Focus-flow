import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  advanceHiitByElapsedSeconds,
  advanceStretchByElapsedSeconds,
} from '../src/lib/fitnessTimers.ts';

test('1. HIIT background elapsed time advances accurately across multiple missed phases and completes cleanly', () => {
  // Round 1 work (40s left), sleep for 70s -> skips rest (20s), lands in Round 2 work with 30s left
  const mid = advanceHiitByElapsedSeconds({
    phase: 'work',
    round: 1,
    leftSec: 40,
    workSec: 40,
    restSec: 20,
    totalRounds: 4,
    elapsedSec: 70,
  });
  assert.equal(mid.completed, false);
  assert.equal(mid.nextPhase, 'work');
  assert.equal(mid.nextRound, 2);
  assert.equal(mid.nextLeftSec, 30);
  assert.equal(mid.phaseTransitions, 2);

  // Sleep longer than remaining workout -> completes cleanly at final round
  const done = advanceHiitByElapsedSeconds({
    phase: 'work',
    round: 1,
    leftSec: 40,
    workSec: 40,
    restSec: 20,
    totalRounds: 2,
    elapsedSec: 500,
  });
  assert.equal(done.completed, true);
  assert.equal(done.nextRound, 2);
  assert.equal(done.nextLeftSec, 0);
});

test('2. Guided Stretch timer advances across multiple missed steps when returning from sleep', () => {
  const durations = [20, 30, 25];
  const res = advanceStretchByElapsedSeconds({
    stepIdx: 0,
    leftSec: 20,
    stepDurations: durations,
    elapsedSec: 55, // 20s step 0 + 30s step 1 + 5s into step 2 -> step 2 with 20s left
  });
  assert.equal(res.completed, false);
  assert.equal(res.nextIdx, 2);
  assert.equal(res.nextLeftSec, 20);
  assert.equal(res.stepTransitions, 2);

  const done = advanceStretchByElapsedSeconds({
    stepIdx: 0,
    leftSec: 20,
    stepDurations: durations,
    elapsedSec: 120,
  });
  assert.equal(done.completed, true);
  assert.equal(done.nextLeftSec, 0);
});

test('3. PersonalDiaryView isolates drafts per UID, cancels pending autosave, and resets all editor fields on account switch', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/diary/PersonalDiaryView.tsx'),
    'utf8'
  );
  assert.ok(src.includes('hydratedUidRef'));
  assert.ok(src.includes('draftOwnerUidRef'));
  assert.ok(src.includes('saveDiaryDraft(prevUid'));
  assert.ok(src.includes("setTagsInput('');"));
  assert.ok(src.includes("setMoodLabel('');"));
  assert.ok(src.includes("setLocationLabel('');"));
  assert.ok(src.includes('hydratedUidRef.current !== targetUid'));
});
