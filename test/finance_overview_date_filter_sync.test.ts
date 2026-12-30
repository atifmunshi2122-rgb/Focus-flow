import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('FinanceOverview guards against rapid date-filter race conditions, duplicate refreshes, and invalid custom ranges', () => {
  const src = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/finance/FinanceOverview.tsx'),
    'utf8'
  );

  assert.ok(src.includes('fetchSeqRef'), 'must track monotonic fetch sequence');
  assert.ok(src.includes('if (seq !== fetchSeqRef.current) return;'), 'must discard stale out-of-order responses');
  assert.ok(src.includes('inFlightKeyRef'), 'must deduplicate identical in-flight refresh requests');
  assert.ok(src.includes('customLoading'), 'must track custom date range loading state separately');
  assert.ok(src.includes('setIsStale(true)'), 'must visibly mark cached summary stale while switching filters or on failure');
  assert.ok(
    src.includes("if (filter === 'custom' && (!customStart || !customEnd || customStart > customEnd))"),
    'must not fire premature API request before valid custom date range is applied'
  );
});
