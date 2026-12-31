import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const lsMap = new Map<string, string>();
if (typeof globalThis.window === 'undefined') {
  Object.defineProperty(globalThis, 'window', {
    value: {
      localStorage: {
        getItem: (k: string) => lsMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          lsMap.set(k, String(v));
        },
        removeItem: (k: string) => {
          lsMap.delete(k);
        },
        clear: () => {
          lsMap.clear();
        },
      },
      dispatchEvent: () => true,
      addEventListener: () => {},
      removeEventListener: () => {},
      matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
      location: { pathname: '/', search: '', hash: '', href: 'http://localhost:3000/' },
      history: { replaceState: () => {}, pushState: () => {} },
    },
    configurable: true,
  });
}
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: globalThis.window.localStorage,
    configurable: true,
  });
}

import { AppProvider } from '../src/context/AppContext.tsx';
import { UnifiedRpgOverviewPanel } from '../src/components/gamification/UnifiedRpgOverviewPanel.tsx';
import {
  getUnifiedRpgViewModel,
  loadCachedAuthoritativeStudyXp,
  saveCachedAuthoritativeStudyXp,
} from '../src/features/gamification/unified/unifiedRpgViewModel.ts';
import {
  loadUnifiedServerSnapshot,
  saveUnifiedServerSnapshot,
  type UnifiedServerHydrationSnapshot,
} from '../src/features/gamification/unified/unifiedRpgStore.ts';
import {
  dispatchAndTrackProgressionEvent,
  getPendingProgressionRetries,
} from '../src/features/gamification/progressionDispatcher.ts';
import {
  applyUnifiedActivityOnce,
  createDefaultUnifiedCharacterProgress,
} from '../src/features/gamification/unified/unifiedRpgEngine.ts';
import type { UnifiedActivityEvent } from '../src/features/gamification/unified/unifiedRpgTypes.ts';
import type { DatabaseSchema } from '../server/db.ts';
import {
  clearMemoryUnifiedStatesForTests,
  loadUnifiedServerState,
  migrateServerLegacyHunterCoins,
  recordServerUnifiedEvent,
} from '../server/unifiedRpgServerService.ts';
import { buildSanitizedSyncDiagnostic } from '../server/gamificationFirestoreStore.ts';

function makeEmptyDb(): DatabaseSchema {
  return {
    users: [],
    userSettings: [],
    gamificationProfiles: [],
    xpTransactions: [],
    xpLedger: [],
    studyTopics: [],
    studyRevisions: [],
    studyGoals: [],
    focusSessions: [],
    tasks: [],
    bills: [],
    savingsGoals: [],
    habits: [],
  } as unknown as DatabaseSchema;
}

function makeServerSnapshot(
  overrides: Partial<UnifiedServerHydrationSnapshot> = {}
): UnifiedServerHydrationSnapshot {
  return {
    ownerUid: 'uid_sync_test',
    overallXp: 0,
    overallLevel: 1,
    currentLevelXp: 0,
    levelXpRequired: 500,
    progressPercent: 0,
    rankStageId: 'E_MINUS',
    rankTierId: 'E',
    rankStageOrder: 1,
    skillPointsTotal: 0,
    skillPointsSpent: 0,
    skillPointsAvailable: 0,
    eligibleForNextTrial: false,
    isMaxRankStage: false,
    nextStageRequirements: null,
    branchStats: {
      academic: {
        topicsMastered: 0,
        revisionsCompleted: 0,
        goalsCompleted: 0,
        studySessionsCompleted: 0,
      },
      combat: {
        verifiedFocusSessions: 0,
        verifiedFocusMinutes: 0,
        tasksCompleted: 0,
        habitsCompleted: 0,
        streakMilestones: 0,
      },
    },
    wallet: {
      balance: 0,
      totalEarned: 0,
      totalSpent: 0,
      migratedLegacyCoins: 0,
      legacyCoinsMigrated: false,
      ownedItemIds: [],
    },
    quests: {},
    inventory: { ownedItemIds: [], equippedBySlot: {} },
    updatedAt: '2026-12-26T09:00:00.000Z',
    ...overrides,
  };
}

function renderPanel(props: React.ComponentProps<typeof UnifiedRpgOverviewPanel>): string {
  return renderToStaticMarkup(
    React.createElement(
      AppProvider,
      null,
      React.createElement(UnifiedRpgOverviewPanel, props)
    )
  );
}

test('1. Fresh matching server profile -> serverSynced=true and renders "Server Synced"', () => {
  const uid = 'usr_guest';
  saveUnifiedServerSnapshot(uid, makeServerSnapshot({ ownerUid: uid, overallXp: 14103, overallLevel: 10 }));

  const vm = getUnifiedRpgViewModel({
    uid,
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshot: makeServerSnapshot({ ownerUid: uid, overallXp: 14103, overallLevel: 10 }),
    serverSnapshotVerified: true,
  });

  assert.equal(vm.serverSynced, true);
  assert.equal(vm.xpSyncMismatch, false);

  const html = renderPanel({
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshotVerified: true,
    serverProfileError: null,
    serverProfileLoading: false,
  });
  assert.ok(html.includes('Server Synced'));
  assert.ok(!html.includes('Stale Snapshot'));
  assert.ok(!html.includes('SYNC MISMATCH'));
});

test('2. Cached snapshot alone (unverified) -> never serverSynced, renders "Stale Snapshot"', () => {
  const uid = 'usr_guest';
  saveUnifiedServerSnapshot(uid, makeServerSnapshot({ ownerUid: uid, overallXp: 14103, overallLevel: 10 }));

  const vm = getUnifiedRpgViewModel({
    uid,
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshot: makeServerSnapshot({ ownerUid: uid, overallXp: 14103, overallLevel: 10 }),
    serverSnapshotVerified: false,
  });

  assert.equal(vm.sourceAuthority, 'server_unified_rpg');
  assert.equal(vm.serverSynced, false);

  const html = renderPanel({
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshotVerified: false,
    serverProfileError: null,
    serverProfileLoading: false,
  });
  assert.ok(html.includes('Stale Snapshot'));
  assert.ok(!html.includes('Server Synced'));
});

test('3. Successful response with wrong owner UID -> rejected by view model and callers', () => {
  const vm = getUnifiedRpgViewModel({
    uid: 'uid_alice',
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshot: makeServerSnapshot({ ownerUid: 'uid_mallory', overallXp: 99999, overallLevel: 50 }),
    serverSnapshotVerified: true,
  });

  assert.equal(vm.sourceAuthority, 'local_fallback');
  assert.equal(vm.serverSynced, false);
  assert.equal(vm.overallXp, 14103);

  const hubSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/GamificationHubView.tsx'),
    'utf8'
  );
  const hunterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.ok(hubSrc.includes('prof.ownerUid !== firebaseUser.uid'));
  assert.ok(hunterSrc.includes('profile.ownerUid !== uid'));
});

test('4-6. HTTP 401, 503, and 500 propagate through api helpers and display clear visible errors', () => {
  const apiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/api.ts'), 'utf8');
  const unifiedStart = apiSrc.indexOf('getUnifiedRpgProfile: async');
  const unifiedEnd = apiSrc.indexOf('recordUnifiedRpgEventWithResult:', unifiedStart);
  assert.ok(!apiSrc.slice(unifiedStart, unifiedEnd).includes('return null;'));

  const legacyStart = apiSrc.indexOf('getGamificationProfile: async');
  const legacyEnd = apiSrc.indexOf('getUnifiedRpgProfile: async', legacyStart);
  assert.ok(!apiSrc.slice(legacyStart, legacyEnd).includes('return null;'));

  for (const statusMsg of [
    'HTTP 401: Unauthorized — please sign in again.',
    'HTTP 503: Service Unavailable — Firebase Admin credentials missing.',
    'HTTP 500: Internal Server Error — Firestore read failed.',
  ]) {
    const html = renderPanel({
      authoritativeStudyXp: 14103,
      authoritativeHydrated: true,
      serverSnapshotVerified: false,
      serverProfileError: statusMsg,
      serverProfileLoading: false,
      onRetryServerProfile: () => {},
    });
    assert.ok(html.includes('SYNC FAILED'), `Expected SYNC FAILED banner for ${statusMsg}`);
    assert.ok(html.includes(statusMsg), `Expected exact error text for ${statusMsg}`);
    assert.ok(html.includes('Retry'));
  }
});

test('7. Network failure with cached snapshot -> "SYNC FAILED — STALE SNAPSHOT" and Retry', () => {
  const uid = 'usr_guest';
  saveUnifiedServerSnapshot(uid, makeServerSnapshot({ ownerUid: uid, overallXp: 14103, overallLevel: 10 }));

  const html = renderPanel({
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshotVerified: false,
    serverProfileError: 'Network error: failed to fetch',
    serverProfileLoading: false,
    onRetryServerProfile: () => {},
  });

  assert.ok(html.includes('Stale Snapshot'));
  assert.ok(html.includes('SYNC FAILED — STALE SNAPSHOT'));
  assert.ok(html.includes('Network error: failed to fetch'));
  assert.ok(html.includes('Retry'));
  assert.ok(!html.includes('Server Synced'));
});

test('8. Loading while cached snapshot exists -> "Checking Server", Retry success -> "Server Synced"', () => {
  const uid = 'usr_guest';
  saveUnifiedServerSnapshot(uid, makeServerSnapshot({ ownerUid: uid, overallXp: 14103, overallLevel: 10 }));

  const loadingHtml = renderPanel({
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshotVerified: false,
    serverProfileError: null,
    serverProfileLoading: true,
  });
  assert.ok(loadingHtml.includes('Checking Server'));
  assert.ok(!loadingHtml.includes('Server Synced'));

  const retriedHtml = renderPanel({
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshotVerified: true,
    serverProfileError: null,
    serverProfileLoading: false,
  });
  assert.ok(retriedHtml.includes('Server Synced'));
});

test('9. Server XP 0 vs Study RPG XP 14,103 -> SYNC MISMATCH displayed, no automatic correction', () => {
  const uid = 'usr_guest';
  saveUnifiedServerSnapshot(uid, makeServerSnapshot({ ownerUid: uid, overallXp: 0, overallLevel: 1 }));

  const vm = getUnifiedRpgViewModel({
    uid,
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshot: makeServerSnapshot({ ownerUid: uid, overallXp: 0, overallLevel: 1 }),
    serverSnapshotVerified: true,
  });

  assert.equal(vm.sourceAuthority, 'server_unified_rpg');
  assert.equal(vm.overallXp, 0, 'Must never overwrite server XP with client XP');
  assert.equal(vm.serverXp, 0);
  assert.equal(vm.studyRpgXp, 14103);
  assert.equal(vm.xpSyncMismatch, true);
  assert.equal(vm.serverUpdatedAt, '2026-12-26T09:00:00.000Z');

  const html = renderPanel({
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshotVerified: true,
    serverProfileError: null,
    serverProfileLoading: false,
    onRetryServerProfile: () => {},
  });
  assert.ok(html.includes('Server Reachable'), 'Verified mismatch must show Server Reachable instead of Server Synced');
  assert.ok(!html.includes('Server Synced'));
  assert.ok(html.includes('SYNC MISMATCH'));
  assert.ok(html.includes('14,103 XP'));
  assert.ok(html.includes('0 XP'));
  assert.ok(!html.includes('>Retry<'), 'Verified mismatch banner must not render an extra Retry button');
});

test('16. P1/P2 hardening: 20s safe-read-only GET dedupe, single Firestore state read & Hunter hero parity notice', () => {
  const apiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/api.ts'), 'utf8');
  assert.ok(apiSrc.includes('function dedupedSafeReadOnlyGet<T>'));
  assert.ok(apiSrc.includes("retry: 'safe-read-only'"));
  assert.ok(apiSrc.includes("dedupedSafeReadOnlyGet('/gamification/unified-profile', 20_000)"));
  assert.ok(apiSrc.includes("dedupedSafeReadOnlyGet('/gamification/profile', 20_000)"));

  const srvSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'server/unifiedRpgServerService.ts'),
    'utf8'
  );
  assert.ok(srvSrc.includes('readAndHydrateGamificationStateDoc(db, userId)'));
  assert.ok(!srvSrc.includes('await hydrateUserGamificationFromFirestore(db, userId);'));

  const hunterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.ok(hunterSrc.includes('data-testid="hunter-hero-sync-notice"'));
  assert.ok(hunterSrc.includes('XP Parity Notice'));
});

test('17. Read-only sync-diagnostic helper exposes exact state presence without leaking UIDs', () => {
  const missing = buildSanitizedSyncDiagnostic('secret_uid_123', null, '2026-12-26T15:00:00.000Z');
  assert.equal(missing.hasPersistedStateDoc, false);
  assert.equal(missing.hasPersistedProfile, false);
  assert.equal(missing.profileTotalXP, null);
  assert.equal(missing.unifiedOverallXp, null);
  assert.equal(missing.readOnly, true);
  assert.ok(!JSON.stringify(missing).includes('secret_uid_123'));

  const present = buildSanitizedSyncDiagnostic(
    'secret_uid_123',
    {
      profile: { userId: 'secret_uid_123', totalXP: 14103, level: 10 },
      recentEventIds: ['ev1', 'ev2'],
      unifiedState: {
        ownerUid: 'secret_uid_123',
        updatedAt: '2026-12-26T14:55:00.000Z',
        character: { overallXp: 0, overallLevel: 1, lifetimeUniqueSourceKeys: ['task:1'] },
        wallet: { balance: 0, legacyCoinsMigrated: false },
      },
    },
    '2026-12-26T15:00:00.000Z'
  );
  assert.equal(present.hasPersistedStateDoc, true);
  assert.equal(present.hasPersistedProfile, true);
  assert.equal(present.profileTotalXP, 14103);
  assert.equal(present.profileLevel, 10);
  assert.equal(present.profileUserIdMatchesAuth, true);
  assert.equal(present.unifiedOverallXp, 0);
  assert.equal(present.unifiedOwnerUidMatchesAuth, true);
  assert.equal(present.recentEventIdsCount, 2);
  assert.equal(present.unifiedLifetimeUniqueSourceKeysCount, 1);
  assert.equal(present.unifiedWalletBalance, 0);
  assert.equal(present.unifiedLegacyCoinsMigrated, false);
  assert.ok(!JSON.stringify(present).includes('secret_uid_123'));
});

test('10. Matching positive totals -> no mismatch', () => {
  const vm = getUnifiedRpgViewModel({
    uid: 'uid_sync_test',
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshot: makeServerSnapshot({ overallXp: 14103, overallLevel: 10 }),
    serverSnapshotVerified: true,
  });

  assert.equal(vm.xpSyncMismatch, false);
  assert.equal(vm.serverSynced, true);
  assert.equal(vm.serverXp, 14103);
  assert.equal(vm.studyRpgXp, 14103);
});

test('11. Study RPG baseline loading/failure -> no fabricated comparison or mismatch', () => {
  const loadingVm = getUnifiedRpgViewModel({
    uid: 'uid_sync_test',
    authoritativeStudyXp: 14103,
    authoritativeHydrated: false,
    serverSnapshot: makeServerSnapshot({ overallXp: 0, overallLevel: 1 }),
    serverSnapshotVerified: true,
  });
  assert.equal(loadingVm.xpSyncMismatch, false);

  const missingVm = getUnifiedRpgViewModel({
    uid: 'uid_sync_test',
    authoritativeStudyXp: null,
    authoritativeHydrated: true,
    serverSnapshot: makeServerSnapshot({ overallXp: 0, overallLevel: 1 }),
    serverSnapshotVerified: true,
  });
  assert.equal(missingVm.xpSyncMismatch, false);
  assert.equal(missingVm.studyRpgXp, null);

  const hunterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.ok(hunterSrc.includes('api\n      .getGamificationProfile()') || hunterSrc.includes('.getGamificationProfile()'));
  assert.ok(!hunterSrc.includes('setUnifiedAuthXp(profile.overallXp)'));
  assert.ok(hunterSrc.includes('authoritativeStudyXp={studyRpgXp}'));
  assert.equal(
    (hunterSrc.match(/serverSnapshotVerified=\{unifiedProfileVerified\}/g) || []).length,
    3
  );
});

test('12. Switching accounts -> no cross-user snapshot leakage', () => {
  saveUnifiedServerSnapshot(
    'uid_account_a',
    makeServerSnapshot({ ownerUid: 'uid_account_a', overallXp: 14103, overallLevel: 10 })
  );
  const vmB = getUnifiedRpgViewModel({
    uid: 'uid_account_b',
    authoritativeStudyXp: 250,
    authoritativeHydrated: true,
    serverSnapshot: makeServerSnapshot({ ownerUid: 'uid_account_a', overallXp: 14103, overallLevel: 10 }),
    serverSnapshotVerified: true,
  });
  assert.equal(vmB.ownerUid, 'uid_account_b');
  assert.equal(vmB.sourceAuthority, 'local_fallback');
  assert.equal(vmB.serverSynced, false);
  assert.equal(vmB.overallXp, 250);
  assert.equal(vmB.serverXp, null);
});

test('13. Switching RPG worlds -> no XP, level, rank, or coin reset', () => {
  const snap = makeServerSnapshot({
    ownerUid: 'uid_world_test',
    overallXp: 14103,
    overallLevel: 10,
    rankStageId: 'D',
    rankTierId: 'D',
    rankStageOrder: 5,
    wallet: {
      balance: 420,
      totalEarned: 500,
      totalSpent: 80,
      migratedLegacyCoins: 0,
      legacyCoinsMigrated: false,
      ownedItemIds: [],
    },
  });
  const solo = getUnifiedRpgViewModel({
    uid: 'uid_world_test',
    worldId: 'solo_leveling',
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshot: snap,
    serverSnapshotVerified: true,
  });
  const souls = getUnifiedRpgViewModel({
    uid: 'uid_world_test',
    worldId: 'soulsborne',
    authoritativeStudyXp: 14103,
    authoritativeHydrated: true,
    serverSnapshot: snap,
    serverSnapshotVerified: true,
  });
  assert.equal(souls.overallXp, solo.overallXp);
  assert.equal(souls.overallLevel, solo.overallLevel);
  assert.equal(souls.rankStageOrder, solo.rankStageOrder);
  assert.equal(souls.coins, solo.coins);
  assert.equal(souls.serverSynced, true);
  assert.equal(souls.xpSyncMismatch, false);
});

test('14-15. Migration retry & replayed activity event mint no duplicate XP or coins', async () => {
  const uid = 'guest_replay_test';
  const baseChar = createDefaultUnifiedCharacterProgress(uid, {
    unifiedRpgEnabled: true,
  });
  const event: UnifiedActivityEvent = {
    eventId: 'evt_replay_task_1',
    sourceKey: 'task:task_replay_1',
    ownerUid: uid,
    type: 'TASK_COMPLETED',
    sourceRecordId: 'task_replay_1',
    occurredAt: '2026-12-26T09:00:00.000Z',
    verified: true,
  };

  const firstEngine = applyUnifiedActivityOnce(baseChar, event);
  const secondEngine = applyUnifiedActivityOnce(firstEngine.state, event);
  assert.equal(firstEngine.status, 'applied');
  assert.equal(secondEngine.status, 'duplicate');
  assert.equal(secondEngine.state.overallXp, firstEngine.state.overallXp);

  clearMemoryUnifiedStatesForTests();
  const db = makeEmptyDb();
  // Seed baseline BEFORE the new task completes so baselineSourceKeys does not already contain task_replay_1
  await loadUnifiedServerState(db, uid);

  db.tasks.push({
    id: 'task_replay_1',
    userId: uid,
    title: 'Solve DP sheet',
    description: 'Practice DP problems',
    priority: 'medium',
    status: 'completed',
    category: 'Study',
    dueDate: '2026-12-26',
    estimatedPomodoros: 1,
    completedPomodoros: 1,
    completedAt: '2026-12-26T09:00:00.000Z',
    createdAt: '2026-12-26T08:00:00.000Z',
    updatedAt: '2026-12-26T09:00:00.000Z',
  });

  const firstSrv = await recordServerUnifiedEvent(db, uid, event);
  const replaySrv = await recordServerUnifiedEvent(db, uid, event);
  assert.equal(firstSrv.status, 'applied');
  assert.equal(replaySrv.status, 'duplicate');
  assert.equal(replaySrv.xpAwarded, 0);
  assert.equal(replaySrv.coinsAwarded, 0);
  assert.equal(replaySrv.profile.overallXp, firstSrv.profile.overallXp);
  assert.equal(replaySrv.profile.wallet.balance, firstSrv.profile.wallet.balance);

  // Migration retry idempotency (second attempt applies zero extra coins/XP)
  const firstMig = await migrateServerLegacyHunterCoins(db, uid, 10);
  const secondMig = await migrateServerLegacyHunterCoins(db, uid, 10);
  assert.equal(firstMig.applied, true);
  assert.equal(secondMig.applied, false);
  assert.equal(secondMig.reason, 'already_migrated');
  assert.equal(secondMig.wallet.balance, firstMig.wallet.balance);
});

test('18. Dashboard XP alignment: studyTopicsForXp, studyGoals, claimed missions, and uid included in rpgOverride', () => {
  const dashSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/dashboard/UnifiedDashboard.tsx'),
    'utf8'
  );
  assert.ok(dashSrc.includes('getClaimedMissionTransactions'));
  assert.ok(dashSrc.includes('api.getStudyGoals()'));
  assert.ok(dashSrc.includes("clientDataCache.get<StudyGoal[]>('study_goals')"));
  assert.ok(dashSrc.includes("clientDataCache.get<StudyTopic[]>('study_topics_xp')"));
  assert.ok(dashSrc.includes("!layoutConfig.hiddenWidgets.includes('gamification')"));

  const rpgBlockStart = dashSrc.indexOf('const rpgOverride = useMemo');
  const rpgBlockEnd = dashSrc.indexOf('const renderWidgetBody', rpgBlockStart);
  const rpgBlock = dashSrc.slice(rpgBlockStart, rpgBlockEnd);
  assert.ok(rpgBlock.includes('userId: uid'), 'rpgOverride must use uid (not user?.id)');
  assert.ok(rpgBlock.includes('studyGoals'), 'rpgOverride must pass studyGoals');
  assert.ok(
    rpgBlock.includes('extraTransactions: getClaimedMissionTransactions(uid)'),
    'rpgOverride must pass claimed mission transactions'
  );
  // Ensure studyTopicsForXp and studyGoals are present in the dependency array too
  const depsStart = rpgBlock.indexOf('}, [');
  const depsSlice = rpgBlock.slice(depsStart);
  assert.ok(depsSlice.includes('studyTopicsForXp'), 'studyTopicsForXp missing from rpgOverride deps');
  assert.ok(depsSlice.includes('studyGoals'), 'studyGoals missing from rpgOverride deps');
  assert.ok(depsSlice.includes('uid'), 'uid missing from rpgOverride deps');
});

test('19. Hunter mismatch consistency: cached Study RPG Hub XP overrides false "Server Synced" badge', () => {
  const uid = 'usr_guest';
  saveUnifiedServerSnapshot(uid, makeServerSnapshot({ ownerUid: uid, overallXp: 0, overallLevel: 1 }));

  const html = renderPanel({
    authoritativeStudyXp: 0,
    authoritativeHydrated: true,
    studyRpgHubDiagnosticXp: 14103,
    serverSnapshotVerified: true,
    serverProfileError: null,
    serverProfileLoading: false,
    onRetryServerProfile: () => {},
  });
  assert.ok(
    html.includes('Server Reachable'),
    'Must show Server Reachable (not Server Synced) when Hub diagnostic XP differs from server XP'
  );
  assert.ok(!html.includes('Server Synced'));
  assert.ok(html.includes('SYNC MISMATCH'));
  assert.ok(html.includes('Study RPG Hub XP'));
  assert.ok(html.includes('14,103 XP'));
  assert.ok(html.includes('0 XP'));
  assert.ok(!html.includes('>Retry<'), 'Verified mismatch banner must not render an extra Retry button');

  const hunterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/HunterSystemView.tsx'),
    'utf8'
  );
  assert.equal(
    (hunterSrc.match(/studyRpgHubDiagnosticXp=\{cachedStudyRpgXp\}/g) || []).length,
    3,
    'All 3 UnifiedRpgOverviewPanel mounts in HunterSystemView must pass studyRpgHubDiagnosticXp'
  );
});

test('20. Read-only Inspect Server State client API & UI wiring (zero auto-polling, UID-safe)', () => {
  const apiSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/api.ts'), 'utf8');
  assert.ok(apiSrc.includes('export interface SanitizedGamificationSyncDiagnostic'));
  assert.ok(apiSrc.includes('getGamificationSyncDiagnostic: async'));
  assert.ok(
    apiSrc.includes("'/gamification/sync-diagnostic'") &&
      apiSrc.includes('dedupedSafeReadOnlyGet<SanitizedGamificationSyncDiagnostic>')
  );

  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/UnifiedRpgOverviewPanel.tsx'),
    'utf8'
  );
  assert.ok(panelSrc.includes('data-testid="inspect-server-state-btn"'));
  assert.ok(panelSrc.includes('Inspect Server State'));
  assert.ok(panelSrc.includes('data-testid="server-sync-diagnostic-card"'));
  assert.ok(panelSrc.includes('Copy JSON'));
  assert.ok(panelSrc.includes('Boolean(firebaseUser?.uid)'));
  assert.ok(panelSrc.includes('activeUidRef.current !== requestedUid'));
});

test('21. Post-reset 0 XP clears stale pre-reset cached Study XP via allowLowerServerCorrection', () => {
  const uid = 'auth_user_reset_cache';
  saveCachedAuthoritativeStudyXp(uid, 14103);
  assert.equal(loadCachedAuthoritativeStudyXp(uid), 14103);

  // Without allowLowerServerCorrection, 0 is ignored; with it, 0 clears stale cache.
  saveCachedAuthoritativeStudyXp(uid, 0, { allowLowerServerCorrection: true });
  assert.equal(loadCachedAuthoritativeStudyXp(uid), 0);

  for (const relPath of [
    'src/components/gamification/HunterSystemView.tsx',
    'src/components/gamification/UnifiedRpgOverviewPanel.tsx',
    'src/components/gamification/GamificationHubView.tsx',
  ]) {
    const src = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
    assert.ok(
      src.includes('allowLowerServerCorrection: true'),
      `${relPath} must pass allowLowerServerCorrection: true when saving server XP`
    );
  }

  // UnifiedRpgOverviewPanel must guard against unhydrated/error fallback of 0 overwriting valid cache
  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/gamification/UnifiedRpgOverviewPanel.tsx'),
    'utf8'
  );
  assert.ok(panelSrc.includes('authoritativeHydrated === true'));
  assert.ok(panelSrc.includes('!serverProfileError'));
});

test('22. Old device reconnecting after reset: stale_epoch (409) discards queued event & syncs authoritative 0 XP', async () => {
  const uid = 'auth_reconnect_epoch_2';
  saveUnifiedServerSnapshot(
    uid,
    makeServerSnapshot({ ownerUid: uid, overallXp: 14103, overallLevel: 10 })
  );
  saveCachedAuthoritativeStudyXp(uid, 14103);

  const postResetProfile = {
    ...makeServerSnapshot({ ownerUid: uid, overallXp: 0, overallLevel: 1 }),
    progressionEpoch: 2,
    rankStageId: 'E_MINUS' as const,
    rankTierId: 'E' as const,
    rankStageOrder: 1,
  };

  const dispatchRes = await dispatchAndTrackProgressionEvent(
    {
      schemaVersion: 1,
      eventId: 'offline_pre_reset_habit_1',
      eventType: 'HABIT_COMPLETED',
      sourceModule: 'habits',
      sourceRecordId: 'habit_offline_1',
      ownerUid: uid,
      occurredAt: '2026-12-30T08:00:00.000Z',
      evidence: { verified: true, dateStr: '2026-12-30' },
    },
    async () => null,
    {
      unifiedEventFn: async () => ({
        ok: false,
        statusCode: 409,
        retryable: false,
        error: 'stale_or_missing_progression_epoch',
        data: {
          status: 'stale_epoch',
          reason: 'stale_or_missing_progression_epoch',
          progressionEpoch: 2,
          xpAwarded: 0,
          coinsAwarded: 0,
          profile: postResetProfile,
        },
      }),
    }
  );

  assert.equal(dispatchRes.valid, true);
  assert.equal(
    getPendingProgressionRetries(uid).some((x) => x.event.eventId === 'offline_pre_reset_habit_1'),
    false,
    'Stale-epoch event must be discarded from retry queue'
  );
  assert.equal(loadUnifiedServerSnapshot(uid)?.overallXp, 0);
  assert.equal(loadUnifiedServerSnapshot(uid)?.progressionEpoch, 2);
  assert.equal(loadCachedAuthoritativeStudyXp(uid), 0);
});
