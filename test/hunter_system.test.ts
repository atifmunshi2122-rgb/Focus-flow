import test from 'node:test';
import assert from 'node:assert/strict';

import {
  allocateHunterStat,
  buildExecutiveReplaySummary,
  buyHunterShopItem,
  completePenaltyZone,
  createHunterDungeon,
  loadHunterState,
  markDailyStretchQuest,
  recordHunterPomodoroComplete,
  recordSquadBossHit,
  resolveHunterRank,
  summonShadowSoldier,
  triggerPenaltyZone,
  unlockAndEquipTitle,
  useHunterLootItem,
} from '../src/features/gamification/hunterSystemEngine.ts';
import {
  createDefaultGameModeSettings,
  GAME_THEME_SKINS,
  getThemeSkin,
  loadGameModeSettings,
  resolveThemeRank,
  saveGameModeSettings,
  shouldAwardGameEvent,
} from '../src/features/gamification/gameMode/gameModeStore.ts';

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

test('Hunter Rank scales deterministically from E-Rank to Monarch-Rank', () => {
  assert.equal(resolveHunterRank(0).current.rank, 'E');
  assert.equal(resolveHunterRank(10).current.rank, 'D');
  assert.equal(resolveHunterRank(50).current.rank, 'C');
  assert.equal(resolveHunterRank(150).current.rank, 'B');
  assert.equal(resolveHunterRank(300).current.rank, 'A');
  assert.equal(resolveHunterRank(500).current.rank, 'S');
  assert.equal(resolveHunterRank(1000).current.rank, 'Monarch');
});

test('Pomodoro clear awards EXP, levels up, drops loot, and advances dungeon/boss', () => {
  memStore.clear();
  const uid = 'hunter_u1';
  const res = recordHunterPomodoroComplete(uid, 'Math Exam Prep', '2026-12-25');
  assert.equal(res.state.totalPomodoros, 1);
  assert.equal(res.state.xp, 25, '25m Pomodoro awards 25 XP under Unified V2');
  assert.equal(res.state.dailyQuests.pomodorosDone, 1);
  assert.equal(res.state.weekendBoss.damageDealtPomodoros, 1);
  assert.equal(res.state.dungeons[0].completedPomodoros, 1);
  assert.ok(res.latestNotification.title.includes('[System]'));
});

test('Stat allocation, dungeon creation, loot usage, and Shadow Soldier summoning work with UID isolation', () => {
  memStore.clear();
  const u1 = 'hunter_a';
  const u2 = 'hunter_b';

  const afterStat = allocateHunterStat(u1, 'INT');
  assert.equal(afterStat.stats.INT, 6);
  assert.equal(afterStat.unspentStatPoints, 2);

  // Separate UID has fresh defaults
  assert.equal(loadHunterState(u2).stats.INT, 5);

  // S-Rank gate is locked at Rank E without a Hidden Dungeon Key
  const blockedSRank = createHunterDungeon(u1, 'OS Final Prep', 's_rank');
  assert.equal(blockedSRank.ok, false);

  // Hard gate is allowed at Rank E
  const afterDungeon = createHunterDungeon(u1, 'OS Final Prep', 'hard');
  assert.equal(afterDungeon.ok, true);
  assert.equal(afterDungeon.state.dungeons[0].targetPomodoros, 8);

  const summon = summonShadowSoldier(u1, 'Igris', 'OS Final Prep', 'INT');
  assert.equal(summon.ok, true);
  assert.equal(summon.state.soldiers.length, 1);
  assert.equal(summon.state.soldiers[0].name, 'Igris');
  assert.equal(summon.state.stats.INT, 7);

  // No shadow stone left -> rejected
  const summonFail = summonShadowSoldier(u1, 'Iron', 'Morning', 'VIT');
  assert.equal(summonFail.ok, false);

  const potion = useHunterLootItem(u1, 'recovery_potion');
  assert.equal(potion.ok, true);
  assert.equal(potion.state.loot.recovery_potion, 0);

  const stretched = markDailyStretchQuest(u1, '2026-12-25');
  assert.equal(stretched.dailyQuests.breakStretched, true);
  assert.equal(stretched.stats.VIT, 6);
});

test('Opt-In Game Mode defaults to OFF, respects trackXpWhileOff, and swaps theme skins', () => {
  memStore.clear();
  const def = createDefaultGameModeSettings();
  assert.equal(def.gameModeEnabled, false);
  assert.equal(def.activeTheme, 'solo_leveling');
  assert.equal(def.immersionLevel, 'lite');
  assert.deepEqual(shouldAwardGameEvent(def), { recordState: false, showUiToast: false });

  const loaded = loadGameModeSettings('gm_user_1');
  assert.equal(loaded.gameModeEnabled, false);

  saveGameModeSettings('gm_user_1', {
    ...loaded,
    trackXpWhileOff: true,
  });
  assert.deepEqual(shouldAwardGameEvent(loadGameModeSettings('gm_user_1')), {
    recordState: true,
    showUiToast: false,
  });

  saveGameModeSettings('gm_user_1', {
    ...loaded,
    gameModeEnabled: true,
    activeTheme: 'jujutsu_kaisen',
    immersionLevel: 'full',
  });
  const active = loadGameModeSettings('gm_user_1');
  assert.deepEqual(shouldAwardGameEvent(active), { recordState: true, showUiToast: true });
  assert.equal(getThemeSkin(active.activeTheme).systemTag, '[ BINDING VOW ]');
});

test('Penalty Zone, Coin Shop, Equipable Titles, Co-op Squad Boss, and Sunday Executive Replay work deterministically', () => {
  memStore.clear();
  const uid = 'hunter_v11';
  const startMs = 1_766_600_000_000;

  // Penalty / Recovery Zone requires full 15 minutes (900s)
  const pz = triggerPenaltyZone(uid, 'Missed yesterday quest', '2026-12-25', startMs);
  assert.equal(pz.penaltyZone.active, true);
  const tooEarly = completePenaltyZone(uid, startMs + 60_000);
  assert.equal(tooEarly.ok, false);
  const cleared = completePenaltyZone(uid, startMs + 900_000);
  assert.equal(cleared.ok, true);
  assert.equal(cleared.state.penaltyZone.active, false);
  assert.equal(cleared.state.penaltyZone.completed, true);
  assert.ok(cleared.state.xp >= 50);

  // Earn coins & buy from shop
  for (let i = 0; i < 4; i++) {
    recordHunterPomodoroComplete(uid, 'Study', '2026-12-25');
  }
  const bought = buyHunterShopItem(uid, 'streak_freeze_scroll');
  assert.equal(bought.ok, true);
  assert.equal(bought.state.shopInventory.streak_freeze_scroll, 1);

  // Equipable Title requires verified eligibility evidence
  const lockedTitle = unlockAndEquipTitle(uid, 'Midnight Grinder');
  assert.equal(lockedTitle.ok, false);
  const titled = unlockAndEquipTitle(uid, 'Midnight Grinder', { lateNightSessionsCount: 1 });
  assert.equal(titled.ok, true);
  assert.equal(titled.state.equippedTitle, 'Midnight Grinder');
  assert.ok(titled.state.unlockedTitles.includes('Midnight Grinder'));

  // Local Personal Raid Boss Hit
  const raid = recordSquadBossHit(uid, 'Atif', 3);
  assert.equal(raid.squadBoss.damageDealt, 3);
  assert.equal(raid.squadBoss.hitLog[0].memberName, 'Atif');

  // Sunday Executive Replay (strict current-week filtering)
  const replay = buildExecutiveReplaySummary({
    uid,
    referenceDate: '2026-12-25',
    timezone: 'Asia/Kolkata',
    focusSessions: [
      {
        startedAt: '2026-12-25T16:45:00Z',
        durationMinutes: 50,
        subjectCode: 'COA',
        mode: 'work',
        status: 'completed',
      },
    ],
    incomes: [{ amountPaise: 50000, date: '2026-12-25' }],
    expenses: [{ amountPaise: 12000, date: '2026-12-25' }],
    mistakesResolvedCount: 4,
  });
  assert.equal(replay.totalFocusMinutes, 50);
  assert.equal(replay.topSubjectOrTask, 'COA (50m)');
  assert.equal(replay.netCashflowPaise, 38000);
  assert.equal(replay.moneySavedPaise, 38000);
  assert.equal(replay.mistakesResolvedCount, 4);
});

test('All 5 Opt-In Game Mode theme skins define complete ranks, labels, allies, and bosses', () => {
  assert.equal(GAME_THEME_SKINS.length, 5);
  const titles = new Set<string>();
  for (const skin of GAME_THEME_SKINS) {
    assert.ok(skin.osTitle.length > 0);
    assert.equal(titles.has(skin.osTitle), false);
    titles.add(skin.osTitle);
    assert.equal(skin.ranks.length, 7);
    assert.equal(skin.presetAllies.length, 5);
    assert.ok(skin.currencyLabel.length > 0);
    assert.ok(skin.stoneLabel.length > 0);
    assert.ok(skin.bossDefaults.soloBossName.length > 0);
    assert.ok(skin.bossDefaults.squadBossName.length > 0);
    const topRank = resolveThemeRank(1000, skin.ranks).current;
    assert.equal(topRank.rank, skin.ranks[6].rank);
  }
});
