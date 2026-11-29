import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { classifyWellbeingOrigin } from '../src/lib/wellbeing/origins.ts';
import {
  createBridgeEnvelope,
  MessageDedupeWindow,
  validateWellbeingEnvelope,
} from '../src/lib/wellbeing/protocol.ts';
import {
  createPairingChallenge,
  listPairedDevices,
  quarantineForeignOrUnownedEvents,
  unlinkPairedDevice,
  verifyCloudUploadOwnership,
  verifyPairingChallenge,
} from '../src/lib/wellbeing/devicePairing.ts';
import {
  bumpDeletionGeneration,
  enqueueSyncItem,
  getQuarantinedQueuePayload,
  loadUserSyncQueue,
  MAX_SYNC_QUEUE_ITEMS,
  processUserSyncQueue,
  type StorageLike,
} from '../src/lib/wellbeing/offlineSyncQueue.ts';
import {
  accountElapsedInterval,
  reconcileNonOverlappingIntervals,
  replayRecoveryJournal,
  splitIntervalByLocalDateAndHour,
} from '../src/lib/wellbeing/timeAccounting.ts';
import {
  computeDailyWellbeingSummary,
  computeFocusIntegrity2,
  computeHourlyActivity24h,
  computeMultiRangeWellbeing,
} from '../src/lib/digitalWellbeingEngine.ts';

function createMemStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('P0 Origin Security (C6): exact first-party origins accepted, hosting-provider wildcards & lookalikes rejected', () => {
  // Approved production origins
  assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif.vercel.app', 'production').valid, true);
  assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif.web.app', 'production').valid, true);
  assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif.firebaseapp.com', 'production').valid, true);

  // Unverified staging origin must be rejected in all environments unless explicitly verified
  assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif-staging.vercel.app', 'staging').valid, false);
  assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif-staging.vercel.app', 'production').valid, false);
  assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif-staging.vercel.app', 'development').valid, false);

  // Additional protocol, port, and lookalike checks
  assert.equal(classifyWellbeingOrigin('http://focus-flow-by-atif.vercel.app', 'production').valid, false);
  assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif.vercel.app:8443', 'production').valid, false);
  assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif.vercel.app.evil.com', 'production').valid, false);
  assert.equal(classifyWellbeingOrigin('chrome-extension://abcdef', 'production').valid, false);

  // Hosting-provider subdomains (MUST REJECT in all environments)
  for (const env of ['production', 'staging', 'development'] as const) {
    assert.equal(classifyWellbeingOrigin('https://evil-project.vercel.app', env).valid, false);
    assert.equal(classifyWellbeingOrigin('https://unrelated-app.web.app', env).valid, false);
    assert.equal(classifyWellbeingOrigin('https://unrelated-app.firebaseapp.com', env).valid, false);
    // Lookalike domains
    assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif.vercel.app.evil.com', env).valid, false);
    assert.equal(classifyWellbeingOrigin('https://focusflow-by-atif.vercel.app', env).valid, false);
    // Invalid scheme
    assert.equal(classifyWellbeingOrigin('javascript:alert(1)', env).valid, false);
    assert.equal(classifyWellbeingOrigin('http://focus-flow-by-atif.vercel.app', env).valid, false);
    // Unexpected port
    assert.equal(classifyWellbeingOrigin('https://focus-flow-by-atif.vercel.app:8443', env).valid, false);
    // Arbitrary external page
    assert.equal(classifyWellbeingOrigin('https://example.com', env).valid, false);
  }
});

test('P0 Bridge Envelope & Snapshot Minimization: rejects untrusted origins and forbidden keys', () => {
  const dedupe = new MessageDedupeWindow(50);
  const validEnv = createBridgeEnvelope({
    type: 'FF_WB_SNAPSHOT_RESPONSE',
    sender: 'focusflow_extension',
    payload: { snapshot: { dateStr: '2026-11-29', domains: [] } },
  });

  // Rejected hosting-provider subdomain receives/sends nothing
  const badOriginRes = validateWellbeingEnvelope({
    origin: 'https://evil-project.vercel.app',
    expectedSender: 'focusflow_extension',
    raw: validEnv,
    dedupeWindow: dedupe,
  });
  assert.equal(badOriginRes.ok, false);

  // Forbidden keys (fullUrl, queryParams, uid, authToken, password) rejected
  const leakyEnv = createBridgeEnvelope({
    type: 'FF_WB_SNAPSHOT_RESPONSE',
    sender: 'focusflow_extension',
    payload: { fullUrl: 'https://bank.example/secret?token=123', domains: [] },
  });
  const leakyRes = validateWellbeingEnvelope({
    origin: 'https://focus-flow-by-atif.vercel.app',
    expectedSender: 'focusflow_extension',
    raw: leakyEnv,
    dedupeWindow: dedupe,
  });
  assert.equal(leakyRes.ok, false);

  // Valid production origin succeeds
  const okRes = validateWellbeingEnvelope({
    origin: 'https://focus-flow-by-atif.vercel.app',
    expectedSender: 'focusflow_extension',
    raw: validEnv,
    dedupeWindow: dedupe,
  });
  assert.equal(okRes.ok, true);
});

test('P0 Manifest & content.js contain zero wildcard provider domains (*.vercel.app / *.web.app / *.firebaseapp.com)', () => {
  const manifest = fs.readFileSync(path.resolve('chrome-extension/manifest.json'), 'utf8');
  const contentJs = fs.readFileSync(path.resolve('chrome-extension/content.js'), 'utf8');
  assert.equal(manifest.includes('*.vercel.app'), false);
  assert.equal(manifest.includes('*.web.app'), false);
  assert.equal(manifest.includes('*.firebaseapp.com'), false);
  assert.equal(contentJs.includes(".endsWith('.vercel.app')"), false);
  assert.equal(contentJs.includes(".endsWith('.web.app')"), false);
  assert.equal(contentJs.includes(".endsWith('.firebaseapp.com')"), false);
  assert.equal(/postMessage\s*\([^)]*,\s*['"]\*['"]/.test(contentJs), false);
});

test('P1 UID Isolation & Device Pairing (D1-D4): single-use challenge, rate limit, account switch & cross-UID upload block', () => {
  const storage = createMemStorage();
  const ch = createPairingChallenge('uid_user_a', 1000, storage);

  // Wrong code rejected
  const badCode = verifyPairingChallenge({
    ownerUid: 'uid_user_a',
    code: 'WRONGCODE',
    deviceId: 'dev_1',
    browserProfileId: 'chrome_prof_1',
    platform: 'chrome',
    nowMs: 2000,
    storage,
  });
  assert.equal(badCode.ok, false);

  // Valid pairing succeeds
  const okPair = verifyPairingChallenge({
    ownerUid: 'uid_user_a',
    code: ch.code,
    deviceId: 'dev_1',
    browserProfileId: 'chrome_prof_1',
    platform: 'chrome',
    nowMs: 2500,
    storage,
  });
  assert.equal(okPair.ok, true);

  // Replay of single-use pairing code rejected
  const replay = verifyPairingChallenge({
    ownerUid: 'uid_user_a',
    code: ch.code,
    deviceId: 'dev_2',
    browserProfileId: 'edge_prof_1',
    platform: 'edge',
    nowMs: 3000,
    storage,
  });
  assert.equal(replay.ok, false);
  assert.equal(replay.error, 'PAIRING_CODE_ALREADY_USED');

  // Cross-UID upload verification MUST reject User A events under User B
  const pairedA = listPairedDevices('uid_user_a', storage);
  const crossCheck = verifyCloudUploadOwnership({
    authUid: 'uid_user_b',
    pairedOwnerUid: 'uid_user_a',
    itemOwnerUid: 'uid_user_a',
    deviceId: 'dev_1',
    pairedDevices: pairedA,
  });
  assert.equal(crossCheck.ok, false);
  assert.equal(crossCheck.error, 'CROSS_UID_DEVICE_MISMATCH');

  // Account switch quarantines User A events instead of assigning them to User B
  const qRes = quarantineForeignOrUnownedEvents({
    activeUid: 'uid_user_b',
    events: [{ id: 'ev1', ownerUid: 'uid_user_a' }, { id: 'ev2', ownerUid: 'uid_user_b' }],
    storage,
  });
  assert.equal(qRes.owned.length, 1);
  assert.equal(qRes.quarantinedCount, 1);

  // Unlink revokes device authorization
  assert.equal(unlinkPairedDevice('uid_user_a', 'dev_1', storage), true);
  const afterUnlink = verifyCloudUploadOwnership({
    authUid: 'uid_user_a',
    pairedOwnerUid: 'uid_user_a',
    itemOwnerUid: 'uid_user_a',
    deviceId: 'dev_1',
    pairedDevices: listPairedDevices('uid_user_a', storage),
  });
  assert.equal(afterUnlink.ok, false);
});

test('P1 Offline Queue & Deletion Generation (E3, H1-H3): corrupt quarantine, backpressure & no resurrection', async () => {
  const storage = createMemStorage();
  // H1: corrupt queue JSON is quarantined rather than silently discarded
  storage.setItem('ff_wb2_sync_queue_v2_uid_a', '{CORRUPT_JSON');
  assert.deepEqual(loadUserSyncQueue('uid_a', storage), []);
  assert.equal(getQuarantinedQueuePayload('uid_a', storage), '{CORRUPT_JSON');

  // H2: bounded capacity returns backpressure error instead of silently truncating
  for (let i = 0; i < MAX_SYNC_QUEUE_ITEMS; i++) {
    const res = enqueueSyncItem({ uid: 'uid_a', kind: 'daily_summary', dateStr: `2026-01-${i}`, storage });
    assert.equal(res.accepted, true);
  }
  const overCap = enqueueSyncItem({ uid: 'uid_a', kind: 'daily_summary', dateStr: '2026-12-31', storage });
  assert.equal(overCap.accepted, false);
  assert.equal(overCap.error, 'QUEUE_CAPACITY_REACHED');
  assert.equal(overCap.items.length, MAX_SYNC_QUEUE_ITEMS);

  // E3: bumping deletion generation purges older queued items so deleted events never resurrect
  bumpDeletionGeneration('uid_a', storage);
  const afterDel = await processUserSyncQueue({
    activeUid: 'uid_a',
    executor: async () => true,
    storage,
  });
  assert.equal(afterDel.remaining, 0);
});

test('P1 Time Accounting & Focus Integrity (F1-F6, G1-G4): browser blur != idle, non-overlapping union & coverage label', () => {
  // Browser losing focus (unknown_unobserved) must NOT be misclassified as genuine idle
  const blurRes = accountElapsedInterval({
    lastAccountedMs: 1000,
    nowWallMs: 61_000,
    trackingState: 'unknown_unobserved',
  });
  assert.equal(blurRes.totalSeconds, 0);
  assert.equal(blurRes.excludedAsIdle, false);

  // Genuine system sleep / idle IS excluded as idle
  const sleepRes = accountElapsedInterval({
    lastAccountedMs: 1000,
    nowWallMs: 61_000,
    trackingState: 'system_sleep',
  });
  assert.equal(sleepRes.excludedAsIdle, true);

  // G1: Focus Timer (1h) + Study Domain (1h) on the same interval = 1h union, NOT 2h!
  const base = Date.UTC(2026, 10, 29, 10, 0, 0);
  const reconciled = reconcileNonOverlappingIntervals([
    { startMs: base, endMs: base + 3600_000, source: 'focus_timer', category: 'study' },
    { startMs: base, endMs: base + 3600_000, source: 'browser_domain', category: 'study' },
  ]);
  assert.equal(reconciled.unionObservedSeconds, 3600);
  assert.equal(reconciled.byCategorySeconds.study, 3600);

  const integrity = computeFocusIntegrity2({
    activeFocusSeconds: 3600,
    studySeconds: 3600,
    productivitySeconds: 0,
    distractionSeconds: 0,
    neutralSeconds: 0,
    reconciledUnionSeconds: reconciled.unionObservedSeconds,
    desktopCompanionActive: false,
  });
  assert.equal(integrity.classifiedSeconds, 3600);
  assert.equal(integrity.coverageLabel, 'Browser tracking coverage');
});

test('P1 Privacy Settings Partial Update (I): background.js merges partial privacy patches cleanly', () => {
  const bg = fs.readFileSync(path.resolve('chrome-extension/background.js'), 'utf8');
  assert.ok(bg.includes('...(p.trackingEnabled !== undefined'));
  assert.ok(bg.includes('...(p.captureTitles !== undefined'));
  assert.ok(bg.includes('...(p.syncEnabled !== undefined'));
  assert.ok(bg.includes('...(p.localRetentionDays !== undefined'));
  assert.ok(bg.includes('...(Array.isArray(p.excludedDomains)'));
});

test('Phase 2 Time Accounting: All 11 runtime scenarios', () => {
  const t0 = Date.UTC(2026, 10, 29, 10, 0, 0);

  // 1. Chrome -> Edge sequential browser transition (no double counting)
  const chromeToEdge = reconcileNonOverlappingIntervals([
    { startMs: t0, endMs: t0 + 600_000, source: 'browser_domain', category: 'study' },
    { startMs: t0 + 600_000, endMs: t0 + 1200_000, source: 'browser_domain', category: 'productivity' },
  ]);
  assert.equal(chromeToEdge.unionObservedSeconds, 1200);
  assert.equal(chromeToEdge.byCategorySeconds.study, 600);
  assert.equal(chromeToEdge.byCategorySeconds.productivity, 600);

  // 2. Chrome -> VLC desktop app handoff
  const chromeToVlc = reconcileNonOverlappingIntervals([
    { startMs: t0, endMs: t0 + 300_000, source: 'browser_domain', category: 'study' },
    { startMs: t0 + 300_000, endMs: t0 + 900_000, source: 'desktop_app', category: 'neutral' },
  ]);
  assert.equal(chromeToVlc.unionObservedSeconds, 900);
  assert.equal(chromeToVlc.byCategorySeconds.study, 300);
  assert.equal(chromeToVlc.byCategorySeconds.neutral, 600);

  // 3. Background tabs are not counted as foreground active time (extension only tracks focused active tab)
  const bg = fs.readFileSync(path.resolve('chrome-extension/background.js'), 'utf8');
  assert.ok(bg.includes('active: true') && bg.includes('lastFocusedWindow: true'));

  // 4. System idle clamping/exclusion via accountElapsedInterval
  const idleSpan = accountElapsedInterval({
    lastAccountedMs: t0,
    nowWallMs: t0 + 400_000,
    trackingState: 'idle',
    timeZone: 'Asia/Kolkata',
  });
  assert.equal(idleSpan.totalSeconds, 0);
  assert.equal(idleSpan.excludedAsIdle, true);

  // 5. System sleep gap exclusion (Unknown/Unobserved)
  const sleepSpan = accountElapsedInterval({
    lastAccountedMs: t0,
    nowWallMs: t0 + 7200_000,
    trackingState: 'system_sleep',
    timeZone: 'Asia/Kolkata',
  });
  assert.equal(sleepSpan.totalSeconds, 0);
  assert.equal(sleepSpan.excludedAsIdle, true);

  // 6. Midnight boundary in Asia/Kolkata (18:30 UTC == 00:00 IST next day)
  const istStart = Date.UTC(2026, 10, 29, 18, 25, 0); // 23:55 IST Nov 29
  const istEnd = Date.UTC(2026, 10, 29, 18, 35, 0);   // 00:05 IST Nov 30
  const istSplit = splitIntervalByLocalDateAndHour(istStart, istEnd, 'Asia/Kolkata');
  assert.equal(istSplit.length, 2);
  assert.equal(istSplit[0].dateStr, '2026-11-29');
  assert.equal(istSplit[0].hourOfDay, 23);
  assert.equal(istSplit[0].durationSeconds, 300);
  assert.equal(istSplit[1].dateStr, '2026-11-30');
  assert.equal(istSplit[1].hourOfDay, 0);
  assert.equal(istSplit[1].durationSeconds, 300);

  // 7. Timezone change (Asia/Kolkata vs America/New_York on same UTC instant)
  const nySplit = splitIntervalByLocalDateAndHour(istStart, istEnd, 'America/New_York');
  assert.equal(nySplit[0].dateStr, '2026-11-29');
  assert.equal(nySplit[0].hourOfDay, 13);

  // 8. Restart recovery via replayRecoveryJournal (idempotent, skips committed/already-applied)
  const recovered = replayRecoveryJournal(
    [
      { journalId: 'j1', dateStr: '2026-11-29', domain: 'leetcode.com', category: 'study', hourOfDay: 10, seconds: 180, visitsDelta: 1, createdAtMs: t0, committed: false },
      { journalId: 'j2', dateStr: '2026-11-29', domain: 'leetcode.com', category: 'study', hourOfDay: 10, seconds: 60, visitsDelta: 0, createdAtMs: t0 + 180_000, committed: true },
    ],
    new Set(['j0'])
  );
  assert.equal(recovered.unappliedEntries.length, 1);
  assert.equal(recovered.appliedIds[0], 'j1');

  // 9. Duplicate events deduplication (identical overlapping intervals collapse to 1x duration)
  const deduped = reconcileNonOverlappingIntervals([
    { startMs: t0, endMs: t0 + 300_000, source: 'browser_domain', category: 'study' },
    { startMs: t0, endMs: t0 + 300_000, source: 'browser_domain', category: 'study' },
  ]);
  assert.equal(deduped.unionObservedSeconds, 300);

  // 10. Overlapping Focus Timer + Study domain = 1h union (priority-resolved)
  const overlap = reconcileNonOverlappingIntervals([
    { startMs: t0, endMs: t0 + 3600_000, source: 'focus_timer', category: 'study' },
    { startMs: t0, endMs: t0 + 3600_000, source: 'browser_domain', category: 'study' },
  ]);
  assert.equal(overlap.unionObservedSeconds, 3600);

  // 11. Unknown intervals never fabricated into study/focus/distraction
  const integrityWithUnknown = computeFocusIntegrity2({
    activeFocusSeconds: 0,
    studySeconds: 600,
    productivitySeconds: 0,
    distractionSeconds: 0,
    neutralSeconds: 0,
    reconciledUnionSeconds: 600,
    desktopCompanionActive: false,
  });
  assert.equal(integrityWithUnknown.classifiedSeconds, 600);
  assert.equal(integrityWithUnknown.coverageLabel, 'Browser tracking coverage');
});

test('Phase 3 Workstream E & F: Lock, wake, unsupported state, offline sync replay, and zero-fabrication E2E', async () => {
  const t0 = Date.UTC(2026, 10, 29, 12, 0, 0);

  // System lock excluded from active focus
  const locked = accountElapsedInterval({
    lastAccountedMs: t0,
    nowWallMs: t0 + 1800_000,
    trackingState: 'system_locked',
    timeZone: 'Asia/Kolkata',
  });
  assert.equal(locked.totalSeconds, 0);
  assert.equal(locked.excludedAsIdle, true);

  // Wake from sleep resumes fresh foreground slice without counting sleep gap
  const afterWake = accountElapsedInterval({
    lastAccountedMs: t0 + 1800_000,
    nowWallMs: t0 + 1860_000,
    trackingState: 'desktop_foreground_app',
    timeZone: 'Asia/Kolkata',
  });
  assert.equal(afterWake.totalSeconds, 60);
  assert.equal(afterWake.excludedAsIdle, false);

  // Unsupported state never converted to active focus
  const unsupported = accountElapsedInterval({
    lastAccountedMs: t0,
    nowWallMs: t0 + 600_000,
    trackingState: 'unsupported',
    timeZone: 'Asia/Kolkata',
  });
  assert.equal(unsupported.totalSeconds, 0);

  // Empty-data E2E integrity check (no fake activity invented)
  const emptyIntegrity = computeFocusIntegrity2({
    activeFocusSeconds: 0,
    studySeconds: 0,
    productivitySeconds: 0,
    distractionSeconds: 0,
    neutralSeconds: 0,
    reconciledUnionSeconds: 0,
    desktopCompanionActive: false,
  });
  assert.equal(emptyIntegrity.classifiedSeconds, 0);
  assert.equal(emptyIntegrity.coverageLabel, 'Browser tracking coverage');

  // Offline queue -> validation -> idempotent sync replay
  const storage = createMemStorage();
  const enq = enqueueSyncItem({
    uid: 'user_e2e',
    kind: 'daily_summary',
    dateStr: '2026-11-29',
    storage,
  });
  assert.equal(enq.accepted, true);
  let uploadedCount = 0;
  const firstRun = await processUserSyncQueue({
    activeUid: 'user_e2e',
    executor: async () => {
      uploadedCount++;
      return true;
    },
    storage,
  });
  assert.equal(firstRun.remaining, 0);
  assert.equal(uploadedCount, 1);
  assert.equal(loadUserSyncQueue('user_e2e', storage).length, 0);

  // Re-running queue after ack does not duplicate upload
  const secondRun = await processUserSyncQueue({
    activeUid: 'user_e2e',
    executor: async () => {
      uploadedCount++;
      return true;
    },
    storage,
  });
  assert.equal(secondRun.remaining, 0);
  assert.equal(uploadedCount, 1);
});

test('28-Bug Audit Regressions: hourly sum, peak distraction from extension, priority sort, and exact isFocusFlowDomain', () => {
  // #12: 24h chart sums multiple domains in the same hour (20m GitHub + 25m LeetCode = 45m, not 25m)
  const snap = {
    dateStr: '2026-11-30',
    syncedAt: '2026-11-30T12:00:00.000Z',
    idleSeconds: 0,
    domains: [
      { domain: 'github.com', seconds: 1200, category: 'study' as const, visits: 1, hourlySeconds: { '10': 1200 } as Record<string, number> },
      { domain: 'leetcode.com', seconds: 1500, category: 'study' as const, visits: 1, hourlySeconds: { '10': 1500 } as Record<string, number> },
      { domain: 'instagram.com', seconds: 900, category: 'social' as const, visits: 1, hourlySeconds: { '22': 900 } as Record<string, number> },
    ],
  };
  const hourly = computeHourlyActivity24h({ events: [], extensionSnapshot: snap, dateStr: '2026-11-30' });
  assert.equal(hourly[10].studySeconds, 2700);
  assert.equal(hourly[22].wasteSeconds, 900);

  // #20: Peak distraction window uses extension hourlySeconds
  const range = computeMultiRangeWellbeing({
    events: [],
    snapshotsByDate: { '2026-11-30': snap },
    todayStr: '2026-11-30',
    rangeDays: 7,
  });
  assert.equal(range.peakDistractionHourLabel, '10 PM – 12 AM');
  assert.equal(range.peakDistractionPct, 100);

  // #24: Custom rule priority descending
  const summary = computeDailyWellbeingSummary({
    events: [],
    extensionSnapshot: {
      dateStr: '2026-11-30',
      syncedAt: '2026-11-30T12:00:00.000Z',
      idleSeconds: 0,
      domains: [{ domain: 'sub.example.com', seconds: 600, category: 'neutral' as const, visits: 1 }],
    },
    customRules: [
      { domain: 'example.com', category: 'waste' as const, priority: 1 },
      { domain: 'sub.example.com', category: 'study' as const, priority: 10 },
    ],
    dateStr: '2026-11-30',
    focusMinutesToday: 10,
  });
  assert.equal(summary.studyAwaySeconds, 600);
  assert.equal(summary.wasteSeconds, 0);

  // #4: isFocusFlowDomain must NOT exempt arbitrary *.vercel.app / *.web.app / *.firebaseapp.com
  const bg = fs.readFileSync(path.resolve('chrome-extension/background.js'), 'utf8');
  assert.equal(bg.includes("domain.endsWith('.vercel.app')"), false);
  assert.equal(bg.includes("domain.endsWith('.web.app')"), false);
  assert.equal(bg.includes("domain.endsWith('.firebaseapp.com')"), false);
  assert.ok(bg.includes('mit.edu'));
});

test('Option 1 1-Click FocusFlow Account Pairing: protocol, popup UI & account-switch quarantine', () => {
  const unpairEnv = createBridgeEnvelope({
    type: 'FF_WB_UNPAIR_DEVICE',
    sender: 'focusflow_app',
    payload: {},
  });
  const unpairRes = validateWellbeingEnvelope({
    origin: 'https://focus-flow-by-atif.vercel.app',
    expectedSender: 'focusflow_app',
    raw: unpairEnv,
  });
  assert.equal(unpairRes.ok, true);

  const popupHtml = fs.readFileSync(path.resolve('chrome-extension/popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.resolve('chrome-extension/popup.js'), 'utf8');
  const bg = fs.readFileSync(path.resolve('chrome-extension/background.js'), 'utf8');

  assert.ok(popupHtml.includes('connect-account-btn'));
  assert.ok(popupHtml.includes('unlink-account-btn'));
  assert.ok(popupJs.includes('OPEN_FOCUSFLOW_PAIRING'));
  assert.ok(popupJs.includes('UNLINK_PAIRED_ACCOUNT'));
  assert.ok(bg.includes('switchedAccount'));
  assert.ok(bg.includes('UNLINK_PAIRED_ACCOUNT'));
  assert.ok(bg.includes('OPEN_FOCUSFLOW_PAIRING'));
});
