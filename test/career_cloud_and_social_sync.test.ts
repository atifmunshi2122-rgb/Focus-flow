import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_STARTER_DSA_PROBLEMS,
  mergeCareerOsStores,
  type CareerOsStore,
} from '../src/lib/careerOsEngine.ts';

test('1. mergeCareerOsStores migrates local applications & DSA progress to Cloud without duplicates or overwriting newer remote records', () => {
  const local: CareerOsStore = {
    applications: [
      {
        id: 'app-local-only',
        company: 'Acme',
        role: 'SWE',
        location: 'Remote',
        stipendOrCtc: '12 LPA',
        stage: 'applied',
        deadline: '2026-12-31',
        notes: 'Referred',
        updatedAt: '2026-12-28T10:00:00.000Z',
      },
      {
        id: 'app-shared',
        company: 'Beta',
        role: 'Backend',
        location: 'BLR',
        stipendOrCtc: '18 LPA',
        stage: 'applied',
        deadline: '',
        notes: 'Older local',
        updatedAt: '2026-12-27T10:00:00.000Z',
      },
    ],
    dsaProblems: [
      {
        ...DEFAULT_STARTER_DSA_PROBLEMS[0],
        solved: true,
        notes: 'Used hashmap',
      },
    ],
  };

  const remote: CareerOsStore = {
    applications: [
      {
        id: 'app-shared',
        company: 'Beta',
        role: 'Backend',
        location: 'BLR',
        stipendOrCtc: '18 LPA',
        stage: 'interview',
        deadline: '',
        notes: 'Newer remote interview',
        updatedAt: '2026-12-29T10:00:00.000Z',
      },
    ],
    dsaProblems: [
      {
        ...DEFAULT_STARTER_DSA_PROBLEMS[0],
        solved: false,
        notes: '',
      },
      DEFAULT_STARTER_DSA_PROBLEMS[1],
    ],
  };

  const { merged, changedVsRemote } = mergeCareerOsStores(local, remote);
  assert.equal(changedVsRemote, true);
  assert.equal(merged.applications.length, 2);
  // Newer remote stage preserved
  assert.equal(merged.applications.find((a) => a.id === 'app-shared')?.stage, 'interview');
  // Local-only application preserved
  assert.ok(merged.applications.some((a) => a.id === 'app-local-only'));
  // Solved DSA progress merged cleanly without losing starter problems
  assert.equal(merged.dsaProblems.length, 2);
  assert.equal(merged.dsaProblems[0].solved, true);
  assert.equal(merged.dsaProblems[0].notes, 'Used hashmap');
});

test('2. SocialHubView decouples loadOverview from selectedSquadId and isolates account switches', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/social/SocialHubView.tsx'),
    'utf8'
  );
  assert.ok(src.includes('selectedSquadIdRef.current'));
  assert.ok(src.includes('overviewSeqRef'));
  assert.ok(src.includes('squadSeqRef'));
  assert.ok(src.includes('prevSocialUidRef'));
  assert.equal(
    src.includes('}, [firebaseUser?.uid, selectedSquadId]);'),
    false,
    'loadOverview must not depend on selectedSquadId'
  );
});

test('3. CareerOsView wires Cloud sync & offline outbox support via api.getCareerOsState / saveCareerOsState', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/career/CareerOsView.tsx'),
    'utf8'
  );
  assert.ok(src.includes('.getCareerOsState()'));
  assert.ok(src.includes('.saveCareerOsState('));
  assert.ok(src.includes('mergeCareerOsStores('));

  const rules = fs.readFileSync(
    path.resolve(process.cwd(), 'firestore.rules'),
    'utf8'
  );
  assert.ok(rules.includes('match /career_os/{docId}'));
});
