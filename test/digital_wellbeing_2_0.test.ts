import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  classifyDomainAndTitle,
  computeDailyWellbeingSummary,
  computeFocusIntegrity2,
  computeHourlyActivity24h,
  computeMultiRangeWellbeing,
  isDistractionCategory,
  isProductiveCategory,
  MIN_INTEGRITY_COVERAGE_SECONDS,
} from '../src/lib/digitalWellbeingEngine.ts';
import {
  accountElapsedInterval,
  getLocalDateStrInTimezone,
  getLocalHourInTimezone,
  replayRecoveryJournal,
  splitIntervalByLocalDateAndHour,
} from '../src/lib/wellbeing/timeAccounting.ts';
import {
  createBridgeEnvelope,
  isAllowedWellbeingOrigin,
  MAX_WELLBEING_PAYLOAD_BYTES,
  MessageDedupeWindow,
  validateWellbeingEnvelope,
  WELLBEING_PROTOCOL_VERSION,
} from '../src/lib/wellbeing/protocol.ts';
import {
  computeBackoffDelayMs,
  enqueueSyncItem,
  loadUserSyncQueue,
  processUserSyncQueue,
  type StorageLike,
} from '../src/lib/wellbeing/offlineSyncQueue.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

// ============================================================================
// 1. UNIT TESTS — DIGITAL WELLBEING ENGINE 2.0 (CLASSIFICATION & INTEGRITY)
// ============================================================================

test('Unit: 6-category deterministic classification, YouTube Shorts vs Lecture, opt-in title toggle & rule priority', () => {
  // Built-in categories
  assert.equal(classifyDomainAndTitle('leetcode.com'), 'study');
  assert.equal(classifyDomainAndTitle('docs.google.com'), 'productivity');
  assert.equal(classifyDomainAndTitle('instagram.com'), 'social');
  assert.equal(classifyDomainAndTitle('netflix.com'), 'entertainment');
  assert.equal(classifyDomainAndTitle('example-unknown-site.org'), 'neutral');

  // Category predicates
  assert.equal(isProductiveCategory('study'), true);
  assert.equal(isProductiveCategory('productivity'), true);
  assert.equal(isDistractionCategory('social'), true);
  assert.equal(isDistractionCategory('entertainment'), true);
  assert.equal(isDistractionCategory('waste'), true); // legacy alias compatibility

  // YouTube Shorts always entertainment regardless of title
  assert.equal(
    classifyDomainAndTitle('youtube.com', 'DBMS Lecture #shorts', 'https://www.youtube.com/shorts/abc123', [], [], true),
    'entertainment'
  );

  // YouTube Lecture: study ONLY when opt-in title matching is enabled
  assert.equal(
    classifyDomainAndTitle('youtube.com', 'Operating System Deadlock Lecture', 'https://www.youtube.com/watch?v=123', [], [], true),
    'study'
  );
  assert.equal(
    classifyDomainAndTitle('youtube.com', 'Operating System Deadlock Lecture', 'https://www.youtube.com/watch?v=123', [], [], false),
    'neutral'
  );

  // Custom rule priority overrides built-in lists and lower-priority rules
  const customRules = [
    { domain: 'reddit.com', category: 'entertainment' as const, priority: 5 },
    { domain: 'reddit.com', category: 'study' as const, priority: 20 },
  ];
  assert.equal(classifyDomainAndTitle('reddit.com', '', '', [], customRules), 'study');
});

test('Unit: Focus Integrity 2.0 returns insufficient_data below 5m and never counts idle/untracked as productive', () => {
  // Below MIN_INTEGRITY_COVERAGE_SECONDS (300s)
  const low = computeFocusIntegrity2({
    activeFocusSeconds: 120,
    studySeconds: 60,
    productivitySeconds: 0,
    distractionSeconds: 0,
    neutralSeconds: 0,
    idleSeconds: 3600,
    unknownSeconds: 1800,
  });
  assert.equal(low.status, 'insufficient_data');
  assert.equal(low.scorePct, null);
  assert.ok(low.classifiedSeconds < MIN_INTEGRITY_COVERAGE_SECONDS);

  // Sufficient data: idle and unknown excluded from productive
  const ready = computeFocusIntegrity2({
    activeFocusSeconds: 1800, // 30m
    studySeconds: 600,        // 10m
    productivitySeconds: 600, // 10m -> 0.85 weight = 510s
    distractionSeconds: 600,  // 10m
    neutralSeconds: 400,      // 0.25 weight = 100s
    idleSeconds: 7200,
  });
  assert.equal(ready.status, 'ready');
  // Reconciled without double-counting Focus Timer over Study/Productivity:
  // productive = max(1800, 600 + 510) = 1800; denom = 1800 + 600 + 100 = 2500; round(1800/2500*100) = 72
  assert.equal(ready.scorePct, 72);
});

test('Unit: Multi-range analytics (7d & 30d) and 24h hourly breakdown', () => {
  const events = [
    {
      id: 'e1',
      dateStr: '2026-11-29',
      startedAt: '2026-11-29T10:15:00.000Z',
      endedAt: '2026-11-29T10:45:00.000Z',
      durationSeconds: 1800,
      category: 'study' as const,
      source: 'extension' as const,
    },
    {
      id: 'e2',
      dateStr: '2026-11-29',
      startedAt: '2026-11-29T14:00:00.000Z',
      endedAt: '2026-11-29T14:15:00.000Z',
      durationSeconds: 900,
      category: 'social' as const,
      source: 'extension' as const,
    },
  ];

  const weekly = computeMultiRangeWellbeing({ events, todayStr: '2026-11-29', rangeDays: 7 });
  assert.equal(weekly.days.length, 7);
  assert.equal(weekly.totalStudySeconds, 1800);
  assert.equal(weekly.totalWasteSeconds, 900);
  assert.equal(weekly.focusStreakDays, 1);

  const monthly = computeMultiRangeWellbeing({ events, todayStr: '2026-11-29', rangeDays: 30 });
  assert.equal(monthly.days.length, 30);

  const hourly = computeHourlyActivity24h({ events, extensionSnapshot: null, dateStr: '2026-11-29' });
  assert.equal(hourly.length, 24);
  const totalHourlyStudy = hourly.reduce((acc, b) => acc + b.studySeconds, 0);
  const totalHourlyWaste = hourly.reduce((acc, b) => acc + b.wasteSeconds, 0);
  assert.equal(totalHourlyStudy, 1800);
  assert.equal(totalHourlyWaste, 900);
});

// ============================================================================
// 2. UNIT TESTS — RELIABLE TIME ACCOUNTING (MIDNIGHT, TIMEZONE, SKEW, JOURNAL)
// ============================================================================

test('Unit: Local midnight & hourly splitting in Asia/Kolkata and America/New_York', () => {
  // 2026-11-29 23:45 IST -> 2026-11-30 00:30 IST (UTC: 18:15Z -> 19:00Z)
  const startMs = Date.parse('2026-11-29T18:15:00.000Z');
  const endMs = Date.parse('2026-11-29T19:00:00.000Z');

  const istSegments = splitIntervalByLocalDateAndHour(startMs, endMs, 'Asia/Kolkata');
  assert.equal(istSegments.length, 2);
  assert.equal(istSegments[0].dateStr, '2026-11-29');
  assert.equal(istSegments[0].hourOfDay, 23);
  assert.equal(istSegments[0].durationSeconds, 900); // 15m before midnight IST
  assert.equal(istSegments[1].dateStr, '2026-11-30');
  assert.equal(istSegments[1].hourOfDay, 0);
  assert.equal(istSegments[1].durationSeconds, 1800); // 30m after midnight IST

  // Same UTC window in America/New_York is afternoon (13:15 -> 14:00 EST), no midnight split
  assert.equal(getLocalDateStrInTimezone(startMs, 'America/New_York'), '2026-11-29');
  assert.equal(getLocalHourInTimezone(startMs, 'America/New_York'), 13);
  const nySegments = splitIntervalByLocalDateAndHour(startMs, endMs, 'America/New_York');
  assert.equal(nySegments.length, 1);
  assert.equal(nySegments[0].durationSeconds, 2700);
});

test('Unit: Monotonic skew clamping, negative wall-clock protection, idle exclusion & recovery journal replay', () => {
  // Backward wall clock jump without monotonic reference -> 0s, clamped
  const backward = accountElapsedInterval({
    lastAccountedMs: 1_700_000_100_000,
    nowWallMs: 1_700_000_000_000,
    trackingState: 'active_foreground',
  });
  assert.equal(backward.totalSeconds, 0);
  assert.equal(backward.clockSkewClamped, true);

  // Backward wall clock WITH valid monotonic reference -> recovers exact 45s monotonic delta
  const monoRecovered = accountElapsedInterval({
    lastAccountedMs: 1_700_000_100_000,
    nowWallMs: 1_700_000_000_000,
    lastMonotonicMs: 10_000,
    nowMonotonicMs: 55_000,
    trackingState: 'active_foreground',
  });
  assert.equal(monoRecovered.totalSeconds, 45);
  assert.equal(monoRecovered.clockSkewClamped, true);

  // Idle or background tab excluded from active accounting
  const idleRes = accountElapsedInterval({
    lastAccountedMs: 1_700_000_000_000,
    nowWallMs: 1_700_000_600_000,
    trackingState: 'idle_or_unfocused',
  });
  assert.equal(idleRes.totalSeconds, 0);
  assert.equal(idleRes.excludedAsIdle, true);

  // Recovery journal idempotent replay skips committed and already-applied entries
  const replay = replayRecoveryJournal(
    [
      { journalId: 'j1', dateStr: '2026-11-29', domain: 'leetcode.com', category: 'study', hourOfDay: 10, seconds: 60, visitsDelta: 1, createdAtMs: 1, committed: true },
      { journalId: 'j2', dateStr: '2026-11-29', domain: 'leetcode.com', category: 'study', hourOfDay: 10, seconds: 30, visitsDelta: 0, createdAtMs: 2, committed: false },
      { journalId: 'j3', dateStr: '2026-11-29', domain: 'github.com', category: 'study', hourOfDay: 10, seconds: 45, visitsDelta: 1, createdAtMs: 3, committed: false },
    ],
    new Set(['j2'])
  );
  assert.equal(replay.unappliedEntries.length, 1);
  assert.equal(replay.unappliedEntries[0].journalId, 'j3');
});

// ============================================================================
// 3. INTEGRATION & SECURITY TESTS — SECURE BRIDGE PROTOCOL (ff-wb-2.0)
// ============================================================================

test('Security: Bridge protocol enforces allowlisted origins, dedupe, 64KB cap, freshness & forbidden keys', () => {
  assert.equal(isAllowedWellbeingOrigin('https://focus-flow-by-atif.vercel.app'), true);
  assert.equal(isAllowedWellbeingOrigin('https://focusflow.vercel.app'), false);
  assert.equal(isAllowedWellbeingOrigin('http://localhost:5173'), true);
  assert.equal(isAllowedWellbeingOrigin('https://evil.example.com'), false);
  assert.equal(isAllowedWellbeingOrigin('javascript:alert(1)'), false);

  const dedupe = new MessageDedupeWindow(100);
  const nowMs = Date.now();
  const validEnv = createBridgeEnvelope({
    type: 'FF_WB_SYNC_RULES',
    sender: 'focusflow_app',
    payload: { rules: [{ domain: 'github.com', category: 'study' }] },
    nowMs,
  });

  // First validation succeeds
  const okRes = validateWellbeingEnvelope({
    origin: 'https://focus-flow-by-atif.vercel.app',
    expectedSender: 'focusflow_app',
    raw: validEnv,
    dedupeWindow: dedupe,
    nowMs,
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.envelope?.protocol, WELLBEING_PROTOCOL_VERSION);

  // Duplicate messageId rejected
  const dupRes = validateWellbeingEnvelope({
    origin: 'https://focus-flow-by-atif.vercel.app',
    expectedSender: 'focusflow_app',
    raw: validEnv,
    dedupeWindow: dedupe,
    nowMs,
  });
  assert.equal(dupRes.ok, false);
  assert.match(dupRes.error || '', /Duplicate/i);

  // Forbidden privileged key rejected
  const privEnv = createBridgeEnvelope({
    type: 'FF_WB_SYNC_RULES',
    sender: 'focusflow_app',
    payload: { firestorePath: 'users/otherUid/finance', uid: 'hijack' },
    nowMs,
  });
  const privRes = validateWellbeingEnvelope({
    origin: 'http://localhost:5173',
    expectedSender: 'focusflow_app',
    raw: privEnv,
    nowMs,
  });
  assert.equal(privRes.ok, false);
  assert.match(privRes.error || '', /forbidden/i);

  // Oversized payload (> 64 KB) rejected
  const bigEnv = createBridgeEnvelope({
    type: 'FF_WB_SYNC_RULES',
    sender: 'focusflow_app',
    payload: { blob: 'x'.repeat(MAX_WELLBEING_PAYLOAD_BYTES + 1024) },
    nowMs,
  });
  const bigRes = validateWellbeingEnvelope({
    origin: 'http://localhost:5173',
    expectedSender: 'focusflow_app',
    raw: bigEnv,
    nowMs,
  });
  assert.equal(bigRes.ok, false);
  assert.match(bigRes.error || '', /limit/i);

  // Stale timestamp (> 5 min old) rejected
  const staleEnv = createBridgeEnvelope({
    type: 'FF_WB_REQUEST_SNAPSHOT',
    sender: 'focusflow_app',
    payload: {},
    nowMs: nowMs - 10 * 60 * 1000,
  });
  const staleRes = validateWellbeingEnvelope({
    origin: 'http://localhost:5173',
    expectedSender: 'focusflow_app',
    raw: staleEnv,
    nowMs,
  });
  assert.equal(staleRes.ok, false);
  assert.match(staleRes.error || '', /freshness/i);
});

// ============================================================================
// 4. FAILURE SIMULATIONS — OFFLINE QUEUE, UID ISOLATION & CORRUPTED STORAGE
// ============================================================================

test('Failure Simulation: Offline queue retains unconfirmed writes with backoff, isolates UIDs & heals corrupted JSON', async () => {
  const storage = createMemoryStorage();
  const t0 = 1_700_000_000_000;

  // Idempotent coalescing
  enqueueSyncItem({ uid: 'userA', kind: 'daily_summary', dateStr: '2026-11-29', nowMs: t0, storage });
  enqueueSyncItem({ uid: 'userA', kind: 'daily_summary', dateStr: '2026-11-29', nowMs: t0 + 1000, storage });
  assert.equal(loadUserSyncQueue('userA', storage).length, 1);

  // Simulated network/Firestore failure -> item is retained with exponential backoff, never discarded
  const failRun = await processUserSyncQueue({
    activeUid: 'userA',
    executor: async () => false,
    nowMs: t0,
    jitterRatio: 0.5,
    storage,
  });
  assert.equal(failRun.failed, 1);
  assert.equal(failRun.remaining, 1);
  const afterFail = loadUserSyncQueue('userA', storage)[0];
  assert.equal(afterFail.attempts, 1);
  assert.equal(afterFail.nextAttemptAtMs, t0 + computeBackoffDelayMs(1, 0.5));

  // UID switch to userB -> userA's pending item is NEVER processed under userB
  let executedForB = 0;
  const userBRun = await processUserSyncQueue({
    activeUid: 'userB',
    executor: async () => {
      executedForB++;
      return true;
    },
    nowMs: t0 + 600_000,
    storage,
  });
  assert.equal(executedForB, 0);
  assert.equal(userBRun.processed, 0);
  assert.equal(loadUserSyncQueue('userA', storage).length, 1);

  // Network recovery for userA after backoff window -> confirmed write clears queue
  const okRun = await processUserSyncQueue({
    activeUid: 'userA',
    executor: async () => true,
    nowMs: t0 + 600_000,
    storage,
  });
  assert.equal(okRun.succeeded, 1);
  assert.equal(okRun.remaining, 0);

  // Corrupted localStorage JSON self-healing
  storage.setItem('ff_wb2_sync_queue_v2_userC', '{corrupted-json[[[');
  const healed = loadUserSyncQueue('userC', storage);
  assert.deepEqual(healed, []);
  assert.equal(storage.getItem('ff_wb2_sync_queue_v2_userC'), null);
});

// ============================================================================
// 5. EXTENSION STATIC AUDIT — MANIFEST V3 & ZERO-innerHTML SAFE DOM
// ============================================================================

test('Extension Audit: manifest.json v2+/v3 validity, icons, and zero innerHTML / wildcard postMessage', () => {
  const extDir = path.resolve(process.cwd(), 'chrome-extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.match(String(manifest.version || ''), /^(2|3)\.\d+\.\d+$/);
  assert.ok(manifest.icons['16'] && manifest.icons['32'] && manifest.icons['48'] && manifest.icons['128']);
  for (const iconPath of Object.values(manifest.icons) as string[]) {
    assert.equal(fs.existsSync(path.join(extDir, iconPath)), true, `Missing icon ${iconPath}`);
  }

  // Verify zero innerHTML usage in shield.js and popup.js (XSS-safe DOM rendering)
  const shieldSrc = fs.readFileSync(path.join(extDir, 'shield.js'), 'utf8');
  const popupSrc = fs.readFileSync(path.join(extDir, 'popup.js'), 'utf8');
  assert.equal(/\.\s*innerHTML\s*=/.test(shieldSrc), false, 'shield.js must not assign innerHTML');
  assert.equal(/\.\s*innerHTML\s*=/.test(popupSrc), false, 'popup.js must not assign innerHTML');

  // Verify zero wildcard postMessage ('*') in content.js
  const contentSrc = fs.readFileSync(path.join(extDir, 'content.js'), 'utf8');
  assert.equal(/postMessage\([^)]*['"]\*['"]\s*\)/.test(contentSrc), false, 'content.js must never use wildcard postMessage "*"');
});

test('Daily Summary: reclassifies extension domains with custom rules and flags daily limit alerts', () => {
  const summary = computeDailyWellbeingSummary({
    events: [],
    extensionSnapshot: {
      dateStr: '2026-11-29',
      syncedAt: '2026-11-29T12:00:00Z',
      domains: [
        { domain: 'instagram.com', seconds: 1200, category: 'social', visits: 4 },
        { domain: 'github.com', seconds: 1800, category: 'study', visits: 3 },
      ],
      shieldEnabled: true,
    },
    focusMinutesToday: 30,
    dateStr: '2026-11-29',
    customRules: [{ domain: 'instagram.com', category: 'social', dailyLimitMinutes: 15 }],
  });

  assert.equal(summary.limitAlerts.length, 1);
  assert.equal(summary.limitAlerts[0].exceeded, true);
  assert.equal(summary.integrity.status, 'ready');
});
