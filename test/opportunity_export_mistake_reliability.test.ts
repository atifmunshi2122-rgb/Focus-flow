import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOpportunityCsvExport,
  restoreOpportunity,
  softDeleteOpportunity,
  updateOpportunityStatus,
} from '../src/lib/opportunity/opportunityEngine.ts';
import type { OpportunityRecord } from '../src/types/opportunity.ts';
import {
  buildMissingModulesNotice,
  getAffectedExportCollections,
  trackedCollectionFetch,
} from '../src/lib/exportIntegrity.ts';
import {
  captureMistakeEvent,
  defaultMistakeMemoryStore,
} from '../src/lib/mistakeMemory/mistakeMemoryEngine.ts';

function makeOpp(overrides: Partial<OpportunityRecord> = {}): OpportunityRecord {
  return {
    id: 'opp_1',
    userId: 'u1',
    title: 'Global Fellowship',
    organization: 'Foundation',
    category: 'academic',
    subcategory: 'Research',
    description: 'Research fellowship',
    mode: 'online',
    cost: 'free',
    officialWebsite: 'https://example.org',
    verificationStatus: 'official_source',
    eligibilityReq: { educationLevel: 'Undergrad' },
    requiredDocuments: [],
    checklist: [],
    favourite: false,
    status: 'saved',
    statusHistory: [{ status: 'saved', at: '2026-12-01T00:00:00.000Z', note: 'Added by user' }],
    notes: '',
    tags: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  };
}

test('Opportunity OS: softDeleteOpportunity, restoreOpportunity, and CSV exclusion', () => {
  const opps = [makeOpp({ id: 'opp_1', title: 'Alpha' }), makeOpp({ id: 'opp_2', title: 'Beta' })];
  const deleted = softDeleteOpportunity(opps, 'opp_1', '2026-12-10T10:00:00.000Z');
  assert.equal(deleted.length, 2);
  assert.equal(deleted[0].deletedAt, '2026-12-10T10:00:00.000Z');

  const csv = buildOpportunityCsvExport(deleted);
  assert.equal(csv.includes('Alpha'), false);
  assert.equal(csv.includes('Beta'), true);

  const restored = restoreOpportunity(deleted, 'opp_1', '2026-12-10T10:05:00.000Z');
  assert.equal(restored[0].deletedAt, null);
  assert.equal(buildOpportunityCsvExport(restored).includes('Alpha'), true);
});

test('Opportunity OS: updateOpportunityStatus deduplicates same status and preserves first submittedAt', () => {
  const initial = [makeOpp()];
  const sameStatus = updateOpportunityStatus(initial, 'opp_1', 'saved', '2026-12-02T00:00:00.000Z');
  assert.equal(sameStatus[0].statusHistory.length, 1);

  const firstAppliedAt = '2026-12-03T12:00:00.000Z';
  const applied = updateOpportunityStatus(sameStatus, 'opp_1', 'applied', firstAppliedAt);
  assert.equal(applied[0].submittedAt, firstAppliedAt);
  assert.equal(applied[0].statusHistory.length, 2);

  const shortlisted = updateOpportunityStatus(applied, 'opp_1', 'shortlisted', '2026-12-05T12:00:00.000Z');
  const reApplied = updateOpportunityStatus(shortlisted, 'opp_1', 'applied', '2026-12-08T12:00:00.000Z');
  assert.equal(reApplied[0].submittedAt, firstAppliedAt);
  assert.equal(reApplied[0].statusHistory.length, 4);
});

test('Export Integrity: tracks failed vs cached_stale collections and builds partial export notice', async () => {
  const failedRes = await trackedCollectionFetch(
    'tasks',
    async () => {
      throw new Error('network down');
    },
    null
  );
  assert.equal(failedRes.status, 'failed');
  assert.deepEqual(failedRes.data, []);

  const staleRes = await trackedCollectionFetch(
    'incomes',
    async () => {
      throw new Error('timeout');
    },
    [{ id: 'inc_1' }]
  );
  assert.equal(staleRes.status, 'cached_stale');
  assert.equal(staleRes.data.length, 1);

  const affected = getAffectedExportCollections(new Set(['tasks', 'income']), {
    tasks: 'failed',
    incomes: 'cached_stale',
    habits: 'failed',
  });
  assert.deepEqual(
    affected.failed.map((f) => f.key),
    ['tasks']
  );
  assert.deepEqual(
    affected.stale.map((s) => s.key),
    ['incomes']
  );

  const notice = buildMissingModulesNotice(affected.failed, affected.stale);
  assert.equal(notice.includes('Tasks'), true);
  assert.equal(notice.includes('Income Transactions'), true);
});

test('Mistake Memory: same eventId is idempotent while distinct eventId increments repeat count', () => {
  const store = defaultMistakeMemoryStore();
  const first = captureMistakeEvent(
    store,
    {
      eventId: 'ev_stable_1',
      userId: 'u1',
      sourceModule: 'manual',
      sourceRecordId: 'manual_ev_stable_1',
      topicId: 'dfs_base_case',
      classification: 'user_confirmed',
      evidenceLevel: 'user_confirmed',
      title: 'Forgot base case in DFS',
      occurredAt: '2026-12-29T10:00:00.000Z',
    },
    '2026-12-29'
  );
  assert.equal(first.action, 'created');
  assert.equal(first.record?.occurrenceCount, 1);

  const duplicateClick = captureMistakeEvent(
    first.store,
    {
      eventId: 'ev_stable_1',
      userId: 'u1',
      sourceModule: 'manual',
      sourceRecordId: 'manual_ev_stable_1',
      topicId: 'dfs_base_case',
      classification: 'user_confirmed',
      evidenceLevel: 'user_confirmed',
      title: 'Forgot base case in DFS',
      occurredAt: '2026-12-29T10:00:01.000Z',
    },
    '2026-12-29'
  );
  assert.equal(duplicateClick.action, 'ignored_duplicate');
  assert.equal(duplicateClick.store.records[0].occurrenceCount, 1);

  const genuineRepeat = captureMistakeEvent(
    duplicateClick.store,
    {
      eventId: 'ev_stable_2',
      userId: 'u1',
      sourceModule: 'manual',
      sourceRecordId: 'manual_ev_stable_2',
      topicId: 'dfs_base_case',
      classification: 'user_confirmed',
      evidenceLevel: 'user_confirmed',
      title: 'Forgot base case in DFS',
      occurredAt: '2026-12-30T10:00:00.000Z',
    },
    '2026-12-30'
  );
  assert.equal(genuineRepeat.action, 'repeated');
  assert.equal(genuineRepeat.record?.occurrenceCount, 2);
});
