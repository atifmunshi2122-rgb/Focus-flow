import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  HUNTER_PROCESSED_EVENT_LIMIT,
  RECOVERY_ZONE_TARGET_SECONDS,
  S_RANK_MIN_POMODOROS,
  abandonRecoveryZone,
  buildExecutiveReplaySummary,
  canCreateSRankGate,
  completePenaltyZone,
  createHunterDungeon,
  getTitleEligibility,
  getWeeklyReplayWindow,
  loadHunterState,
  markDailyStretchQuest,
  pauseRecoveryZone,
  recordSquadBossHit,
  recordVerifiedFocusCompletion,
  resumeRecoveryZone,
  saveHunterState,
  startRecoveryZone,
  syncAndClaimDailyQuests,
  unlockAndEquipTitle,
  useHunterLootItem,
} from '../src/features/gamification/hunterSystemEngine.ts';

const memStore = new Map<string, string>();
if (typeof globalThis.localStorage === 'undefined') {
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => memStore.get(k) ?? null,
      setItem: (k: string, v: string) => void memStore.set(k, v),
      removeItem: (k: string) => void memStore.delete(k),
      clear: () => memStore.clear(),
    },
    configurable: true,
  });
}

function resetStore() {
  memStore.clear();
  if (typeof globalThis.localStorage !== 'undefined') {
    globalThis.localStorage.clear();
  }
}

// ============================================================================
// P0: Authoritative, Idempotent Focus Completion & Anti-Exploit (HC-01..HC-10)
// ============================================================================

test('HC: Valid live_timer work completion awards once and duplicate sessionId is a strict no-op', () => {
  resetStore();
  const uid = 'hc_u1';
  const first = recordVerifiedFocusCompletion({
    uid,
    sessionId: 'sess_001',
    mode: 'work',
    status: 'completed',
    endReason: 'completed',
    source: 'live_timer',
    startedAt: '2026-12-25T10:00:00+05:30',
    endedAt: '2026-12-25T10:25:00+05:30',
    durationMinutes: 25,
    label: 'Algorithms',
    timezone: 'Asia/Kolkata',
  });
  assert.equal(first.awarded, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.state.totalPomodoros, 1);
  assert.equal(first.state.coins, 25);

  const dup = recordVerifiedFocusCompletion({
    uid,
    sessionId: 'sess_001',
    mode: 'work',
    status: 'completed',
    endReason: 'completed',
    source: 'live_timer',
    startedAt: '2026-12-25T10:00:00+05:30',
    endedAt: '2026-12-25T10:25:00+05:30',
    durationMinutes: 25,
    label: 'Algorithms',
    timezone: 'Asia/Kolkata',
  });
  assert.equal(dup.awarded, false);
  assert.equal(dup.duplicate, true);
  assert.equal(dup.reason, 'already_processed');
  assert.equal(dup.state.totalPomodoros, 1);
  assert.equal(dup.state.coins, 25);
});

test('HC: Breaks, interrupted/skipped/abandoned sessions, manual logs, imports, and missing sessionIds are rejected', () => {
  resetStore();
  const uid = 'hc_u2';
  const invalidCases = [
    { sessionId: '', mode: 'work', status: 'completed', source: 'live_timer', expected: 'missing_session_id' },
    { sessionId: 'b1', mode: 'short_break', status: 'completed', source: 'live_timer', expected: 'non_work_mode' },
    { sessionId: 'b2', mode: 'long_break', status: 'completed', source: 'live_timer', expected: 'non_work_mode' },
    { sessionId: 'i1', mode: 'work', status: 'interrupted', source: 'live_timer', expected: 'incomplete_session' },
    { sessionId: 'i2', mode: 'work', status: 'in_progress', source: 'live_timer', expected: 'incomplete_session' },
    { sessionId: 's1', mode: 'work', status: 'completed', endReason: 'skipped', source: 'live_timer', expected: 'non_completed_end_reason' },
    { sessionId: 'a1', mode: 'work', status: 'completed', endReason: 'abandoned', source: 'live_timer', expected: 'non_completed_end_reason' },
    { sessionId: 'm1', mode: 'work', status: 'completed', source: 'manual_log', expected: 'unverified_source' },
    { sessionId: 'im1', mode: 'work', status: 'completed', source: 'import', expected: 'unverified_source' },
  ];

  for (const c of invalidCases) {
    const res = recordVerifiedFocusCompletion({
      uid,
      sessionId: c.sessionId,
      mode: c.mode,
      status: c.status,
      endReason: c.endReason,
      source: c.source,
      startedAt: '2026-12-25T10:00:00+05:30',
      timezone: 'Asia/Kolkata',
    });
    assert.equal(res.awarded, false, `Case ${c.expected} must not award`);
    assert.equal(res.reason, c.expected);
  }

  const finalState = loadHunterState(uid, '2026-12-25');
  assert.equal(finalState.totalPomodoros, 0);
  assert.equal(finalState.coins, 0);
  assert.equal(finalState.xp, 0);
});

test('HC: Processed event ledger is bounded at HUNTER_PROCESSED_EVENT_LIMIT (500)', () => {
  resetStore();
  const uid = 'hc_u3';
  const base = loadHunterState(uid, '2026-12-25');
  base.processedEventIds = Array.from({ length: HUNTER_PROCESSED_EVENT_LIMIT }, (_, i) => `focus_old_${i}`);
  saveHunterState(base);

  const res = recordVerifiedFocusCompletion({
    uid,
    sessionId: 'sess_501',
    mode: 'work',
    status: 'completed',
    endReason: 'completed',
    source: 'stopwatch',
    startedAt: '2026-12-25T11:00:00+05:30',
    timezone: 'Asia/Kolkata',
  });
  assert.equal(res.awarded, true);
  assert.equal(res.state.processedEventIds.length, HUNTER_PROCESSED_EVENT_LIMIT);
  assert.equal(res.state.processedEventIds[0], 'focus_sess_501');
});

// ============================================================================
// P1: Truthful Once-Per-Day Daily Quests (DQ-01..DQ-11)
// ============================================================================

test('DQ: Daily quests award once per local day and reset cleanly on next local day', () => {
  resetStore();
  const uid = 'dq_u1';
  const day1 = '2026-12-25';

  // 4 verified Pomodoros trigger +100 XP bonus exactly on the 4th
  for (let i = 1; i <= 4; i++) {
    const res = recordVerifiedFocusCompletion({
      uid,
      sessionId: `dq_s_${i}`,
      mode: 'work',
      status: 'completed',
      source: 'live_timer',
      startedAt: `${day1}T10:0${i}:00+05:30`,
      timezone: 'Asia/Kolkata',
    });
    assert.equal(Boolean(res.dailyPomodoroBonusAwarded), i === 4);
  }

  // 5th Pomodoro must NOT re-award daily pomodoro bonus
  const fifth = recordVerifiedFocusCompletion({
    uid,
    sessionId: 'dq_s_5',
    mode: 'work',
    status: 'completed',
    source: 'live_timer',
    startedAt: `${day1}T11:00:00+05:30`,
    timezone: 'Asia/Kolkata',
  });
  assert.equal(Boolean(fifth.dailyPomodoroBonusAwarded), false);

  const coinsBefore = fifth.state.coins;
  const stonesBefore = fifth.state.loot.shadow_stone;

  // Sync expense + task evidence once -> +30 coins, +1 shadow stone
  const sync1 = syncAndClaimDailyQuests(
    uid,
    { verifiedTodayExpenseCount: 2, verifiedTodayCompletedTaskCount: 1 },
    day1
  );
  assert.deepEqual(sync1.claimedRewards, ['expense', 'task']);
  assert.equal(sync1.state.coins, coinsBefore + 30);
  assert.equal(sync1.state.loot.shadow_stone, stonesBefore + 1);

  // Reload / repeated sync on same day -> zero duplicate claims
  const sync2 = syncAndClaimDailyQuests(
    uid,
    { verifiedTodayExpenseCount: 5, verifiedTodayCompletedTaskCount: 3 },
    day1
  );
  assert.deepEqual(sync2.claimedRewards, []);
  assert.equal(sync2.state.coins, coinsBefore + 30);
  assert.equal(sync2.state.loot.shadow_stone, stonesBefore + 1);

  // Stretch quest -> +1 VIT once/day
  const vitBefore = sync2.state.stats.VIT;
  const st1 = markDailyStretchQuest(uid, day1);
  assert.equal(st1.stats.VIT, vitBefore + 1);
  const st2 = markDailyStretchQuest(uid, day1);
  assert.equal(st2.stats.VIT, vitBefore + 1);

  // Next local day resets claims cleanly
  const day2 = '2026-12-26';
  const nextDaySync = syncAndClaimDailyQuests(
    uid,
    { verifiedTodayExpenseCount: 1, verifiedTodayCompletedTaskCount: 0 },
    day2
  );
  assert.deepEqual(nextDaySync.claimedRewards, ['expense']);
  assert.equal(nextDaySync.state.dailyQuests.dateStr, day2);
  assert.equal(nextDaySync.state.dailyQuests.pomodorosDone, 0);
  assert.equal(nextDaySync.state.dailyQuests.claimed.stretch, false);
});

// ============================================================================
// P1: Verified 15-Minute Recovery Zone (RZ-01..RZ-08)
// ============================================================================

test('RZ: Recovery Zone enforces 900s elapsed, handles pause/resume, rejects backward clock & duplicate claim', () => {
  resetStore();
  const uid = 'rz_u1';
  const t0 = 1_766_600_000_000;

  // Start sprint
  const started = startRecoveryZone(uid, 'Rebuild focus', '2026-12-25', t0);
  assert.equal(started.penaltyZone.status, 'active');

  // 0s -> rejected
  const at0 = completePenaltyZone(uid, t0);
  assert.equal(at0.ok, false);
  assert.equal(at0.remainingSeconds, RECOVERY_ZONE_TARGET_SECONDS);

  // Backward clock -> rejected
  const backward = completePenaltyZone(uid, t0 - 5_000);
  assert.equal(backward.ok, false);
  assert.ok(backward.reason?.toLowerCase().includes('backward'));

  // Pause after 500s, resume 1000s later -> accumulated stays 500s
  pauseRecoveryZone(uid, t0 + 500_000);
  const resumed = resumeRecoveryZone(uid, t0 + 1_500_000);
  assert.equal(resumed.penaltyZone.accumulatedSeconds, 500);

  // 399s after resume (total 899s) -> rejected
  const at899 = completePenaltyZone(uid, t0 + 1_500_000 + 399_000);
  assert.equal(at899.ok, false);
  assert.equal(at899.remainingSeconds, 1);

  // 400s after resume (total 900s) -> succeeds once with +50 XP
  const at900 = completePenaltyZone(uid, t0 + 1_500_000 + 400_000);
  assert.equal(at900.ok, true);
  assert.equal(at900.state.xp, 50);
  assert.equal(at900.state.penaltyZone.status, 'completed');

  // Second claim on completed sprint -> rejected, XP unchanged
  const dupClaim = completePenaltyZone(uid, t0 + 1_500_000 + 500_000);
  assert.equal(dupClaim.ok, false);
  assert.equal(dupClaim.state.xp, 50);

  // Abandon flow clears sprint without awarding XP
  startRecoveryZone(uid, 'Second sprint', '2026-12-25', t0 + 2_000_000);
  const abandoned = abandonRecoveryZone(uid);
  assert.equal(abandoned.penaltyZone.active, false);
  assert.equal(abandoned.penaltyZone.status, 'abandoned');
  assert.equal(abandoned.xp, 50);
});

// ============================================================================
// P1: Engine-Enforced Titles & S-Rank Gate Rules (TG-01..TG-12)
// ============================================================================

test('TG: Title eligibility is enforced in engine, rejects unknown/ineligible, preserves legacy unlocked', () => {
  resetStore();
  const uid = 'tg_u1';

  // Unknown title rejected
  const unknown = unlockAndEquipTitle(uid, 'Fake Monarch');
  assert.equal(unknown.ok, false);

  // Ineligible titles rejected
  assert.equal(unlockAndEquipTitle(uid, 'midnight_grinder').ok, false);
  assert.equal(unlockAndEquipTitle(uid, 'bug_exorcist').ok, false);
  assert.equal(unlockAndEquipTitle(uid, 'monarch_of_focus').ok, false);
  assert.equal(unlockAndEquipTitle(uid, 'squad_vanguard').ok, false);

  // Verified late-night session (23:15 IST) unlocks Midnight Grinder
  recordVerifiedFocusCompletion({
    uid,
    sessionId: 'tg_late_1',
    mode: 'work',
    status: 'completed',
    source: 'live_timer',
    startedAt: '2026-12-25T23:15:00+05:30',
    timezone: 'Asia/Kolkata',
  });
  const midnight = unlockAndEquipTitle(uid, 'midnight_grinder');
  assert.equal(midnight.ok, true);
  assert.equal(midnight.state.equippedTitle, 'Midnight Grinder');

  // Resolved mistake evidence unlocks Bug Exorcist
  const bugEx = unlockAndEquipTitle(uid, 'bug_exorcist', { resolvedMistakesCount: 1 });
  assert.equal(bugEx.ok, true);
  assert.equal(bugEx.state.equippedTitle, 'Bug Exorcist');

  // Squad hit unlocks Squad Vanguard
  recordSquadBossHit(uid, 'Atif', 1);
  assert.equal(unlockAndEquipTitle(uid, 'squad_vanguard').ok, true);

  // Legacy unlocked title preserved even if pomodoros < 10
  const st = loadHunterState(uid);
  st.unlockedTitles = [...st.unlockedTitles, 'Monarch of Focus'];
  saveHunterState(st);
  const elig = getTitleEligibility(loadHunterState(uid));
  const monarchItem = elig.find((x) => x.id === 'monarch_of_focus');
  assert.equal(monarchItem?.unlocked, true);
  assert.equal(unlockAndEquipTitle(uid, 'monarch_of_focus').ok, true);
});

test('TG: S-Rank gate requires Rank A (300 pomodoros) or atomically consumes 1 Hidden Dungeon Key', () => {
  resetStore();
  const uid = 'tg_u2';

  // Rank E, 0 keys -> blocked
  const check0 = canCreateSRankGate(loadHunterState(uid));
  assert.equal(check0.allowed, false);
  const blocked = createHunterDungeon(uid, 'Red Gate', 's_rank');
  assert.equal(blocked.ok, false);

  // Give 1 key -> allowed via key, atomically decrements to 0
  const st1 = loadHunterState(uid);
  st1.loot.hidden_dungeon_key = 1;
  saveHunterState(st1);
  const viaKey = createHunterDungeon(uid, 'Red Gate Key', 's_rank');
  assert.equal(viaKey.ok, true);
  assert.equal(viaKey.consumedKey, true);
  assert.equal(viaKey.state.loot.hidden_dungeon_key, 0);
  assert.equal(viaKey.state.dungeons[0].grade, 's_rank');

  // Second attempt with 0 keys -> blocked again
  assert.equal(createHunterDungeon(uid, 'Red Gate 2', 's_rank').ok, false);

  // Rank A (300+ pomodoros) + 1 key -> allowed via rank WITHOUT consuming key
  const st2 = loadHunterState(uid);
  st2.totalPomodoros = S_RANK_MIN_POMODOROS;
  st2.loot.hidden_dungeon_key = 1;
  saveHunterState(st2);
  const viaRank = createHunterDungeon(uid, 'Rank A Gate', 's_rank');
  assert.equal(viaRank.ok, true);
  assert.equal(viaRank.consumedKey, false);
  assert.equal(viaRank.state.loot.hidden_dungeon_key, 1);

  // Direct key usage from inventory creates S-Rank gate and decrements key atomically
  const usedKey = useHunterLootItem(uid, 'hidden_dungeon_key');
  assert.equal(usedKey.ok, true);
  assert.equal(usedKey.state.loot.hidden_dungeon_key, 0);
  assert.equal(usedKey.state.dungeons[0].grade, 's_rank');
});

// ============================================================================
// P1: Correct Weekly Replay Window, Timezone & Net Cashflow (WR-01..WR-11)
// ============================================================================

test('WR: Weekly Replay filters strictly to Monday-Sunday in timezone, preserves negative net cashflow, and shows honest empty state', () => {
  resetStore();
  const uid = 'wr_u1';

  // 2026-12-25 is Friday -> week is Mon 2026-12-21 to Sun 2026-12-27
  const win = getWeeklyReplayWindow('2026-12-25', 'Asia/Kolkata');
  assert.equal(win.rangeStart, '2026-12-21');
  assert.equal(win.rangeEnd, '2026-12-27');

  // Empty state must be honest
  const emptyReplay = buildExecutiveReplaySummary({
    uid,
    referenceDate: '2026-12-25',
    timezone: 'Asia/Kolkata',
    focusSessions: [],
    incomes: [],
    expenses: [],
    mistakes: [],
  });
  assert.equal(emptyReplay.totalFocusMinutes, 0);
  assert.equal(emptyReplay.peakFocusHour, 'No completed focus sessions this week');
  assert.equal(emptyReplay.topSubjectOrTask, 'No completed focus sessions this week');

  // Strict window filtering + negative net cashflow + timezone hour bucketing
  // 2026-12-25T18:00:00Z = 2026-12-25 23:30 IST (hour 23), 13:00 EST (hour 13)
  const replayIst = buildExecutiveReplaySummary({
    uid,
    referenceDate: '2026-12-25',
    timezone: 'Asia/Kolkata',
    focusSessions: [
      { startedAt: '2026-12-20T12:00:00+05:30', durationMinutes: 90, subjectCode: 'OLD', mode: 'work', status: 'completed' }, // prev week
      { startedAt: '2026-12-28T12:00:00+05:30', durationMinutes: 90, subjectCode: 'NEXT', mode: 'work', status: 'completed' }, // next week
      { startedAt: '2026-12-25T18:00:00Z', durationMinutes: 45, subjectCode: 'DBMS', mode: 'work', status: 'completed' },
      { startedAt: '2026-12-25T10:00:00+05:30', durationMinutes: 25, subjectCode: 'BRK', mode: 'short_break', status: 'completed' },
      { startedAt: '2026-12-25T11:00:00+05:30', durationMinutes: 25, subjectCode: 'DEL', mode: 'work', status: 'completed', deletedAt: '2026-12-25T12:00:00Z' },
    ],
    incomes: [
      { amountPaise: 10000, date: '2026-12-22' },
      { amountPaise: 99999, date: '2026-12-15' }, // out of week
      { amountPaise: 50000 }, // missing date -> excluded
    ],
    expenses: [
      { amountPaise: 35000, date: '2026-12-24' },
      { amountPaise: 88888, date: '2026-12-10' }, // out of week
    ],
    mistakes: [
      { resolved: true, resolvedAt: '2026-12-23T10:00:00Z' },
      { resolved: true, resolvedAt: '2026-12-19T10:00:00Z' }, // prev week
      { resolved: false, resolvedAt: '2026-12-24T10:00:00Z' },
    ],
  });

  assert.equal(replayIst.totalFocusMinutes, 45);
  assert.equal(replayIst.completedSessionCount, 1);
  assert.equal(replayIst.peakFocusHour, '23:00 – 00:00');
  assert.equal(replayIst.topSubjectOrTask, 'DBMS (45m)');
  assert.equal(replayIst.netCashflowPaise, -25000); // negative preserved truthfully!
  assert.equal(replayIst.mistakesResolvedCount, 1);

  const replayNy = buildExecutiveReplaySummary({
    uid,
    referenceDate: '2026-12-25',
    timezone: 'America/New_York',
    focusSessions: [
      { startedAt: '2026-12-25T18:00:00Z', durationMinutes: 45, subjectCode: 'DBMS', mode: 'work', status: 'completed' },
    ],
    incomes: [],
    expenses: [],
  });
  assert.equal(replayNy.peakFocusHour, '13:00 – 14:00');
});

// ============================================================================
// Static Security, Anti-Exploit, Local Raid Truthfulness, Zero-Firestore & ARIA
// ============================================================================

test('Static audit: exploit buttons removed, local raid truthful, zero Firestore in Hunter, and full ARIA tabs present', () => {
  const root = path.resolve(process.cwd());
  const pomodoroSrc = fs.readFileSync(path.join(root, 'src/components/focus/PomodoroTimer.tsx'), 'utf8');
  const hunterViewSrc = fs.readFileSync(path.join(root, 'src/components/gamification/HunterSystemView.tsx'), 'utf8');
  const hunterEngineSrc = fs.readFileSync(path.join(root, 'src/features/gamification/hunterSystemEngine.ts'), 'utf8');
  const bannerSrc = fs.readFileSync(path.join(root, 'src/components/gamification/worlds/WorldHeroBanner.tsx'), 'utf8');
  const appCtxSrc = fs.readFileSync(path.join(root, 'src/context/AppContext.tsx'), 'utf8');

  // Exploit paths removed
  assert.equal(pomodoroSrc.includes('recordHunterPomodoroComplete'), false, 'PomodoroTimer must not award Hunter XP on manual log');
  assert.equal(hunterViewSrc.includes('recordHunterPomodoroComplete'), false, 'HunterSystemView must not call recordHunterPomodoroComplete');
  assert.equal(hunterViewSrc.includes('+1 Focus Clear'), false, '+1 Focus Clear button must be removed');
  assert.equal(hunterViewSrc.includes('Simulate Penalty'), false, 'Simulate Penalty button must be removed');
  assert.equal(hunterViewSrc.includes('2x XP on All 4'), false, 'Unimplemented 2x XP on All 4 badge must be removed');

  // Authoritative wiring in AppContext
  assert.equal(appCtxSrc.includes('recordVerifiedFocusCompletion'), true, 'AppContext must call recordVerifiedFocusCompletion');

  // Local Personal Raid truthfulness
  assert.equal(hunterViewSrc.includes('PERSONAL RAID (LOCAL SIMULATION)'), true);
  assert.equal(hunterViewSrc.includes('Log Practice Hit'), true);
  assert.equal(hunterViewSrc.includes('Local to this browser/device; other members do not sync.'), true);

  // Zero Firestore imports in Hunter engine
  assert.equal(hunterEngineSrc.includes('firebase/firestore'), false);
  assert.equal(hunterEngineSrc.includes('getFirestore'), false);

  // Full ARIA tablist / tabpanel & keyboard navigation
  assert.equal(bannerSrc.includes('role="tablist"'), true);
  assert.equal(bannerSrc.includes('role="tab"'), true);
  assert.equal(bannerSrc.includes('aria-controls='), true);
  assert.equal(bannerSrc.includes('ArrowRight'), true);
  assert.equal(bannerSrc.includes('ArrowLeft'), true);
  assert.equal(bannerSrc.includes('Home'), true);
  assert.equal(bannerSrc.includes('End'), true);
  assert.equal(hunterViewSrc.includes('role="tabpanel"'), true);
  assert.equal(hunterViewSrc.includes('aria-labelledby='), true);

  // All 5 worlds have distinct hero/layout branches (4 explicit + solo_leveling default)
  for (const world of ['jujutsu_kaisen', 'soulsborne', 'cyberpunk', 'minimal_rpg']) {
    assert.equal(bannerSrc.includes(world), true, `WorldHeroBanner should handle ${world}`);
  }
});
