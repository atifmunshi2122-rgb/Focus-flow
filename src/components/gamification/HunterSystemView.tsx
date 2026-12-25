import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Crown,
  Flame,
  Gift,
  Plus,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Users,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeSegmentedControl,
} from '../ui/ThemePrimitives.tsx';
import {
  allocateHunterStat,
  buildExecutiveReplaySummary,
  buyHunterShopItem,
  completePenaltyZone,
  createHunterDungeon,
  HUNTER_STAT_DESCRIPTIONS,
  HUNTER_TITLES,
  loadHunterState,
  LOOT_CATALOG,
  markDailyStretchQuest,
  recordHunterPomodoroComplete,
  recordSquadBossHit,
  SHOP_CATALOG,
  summonShadowSoldier,
  triggerPenaltyZone,
  unlockAndEquipTitle,
  useHunterLootItem,
  xpNeededForLevel,
  type ExecutiveReplaySummary,
  type GateGrade,
  type HunterStatKey,
  type HunterSystemState,
  type LootItemId,
  type ShopItemId,
} from '../../features/gamification/hunterSystemEngine.ts';
import { api } from '../../lib/api.ts';
import { getTodayDateString } from '../../lib/dateTime.ts';
import {
  emitSystemToast,
  GAME_MODE_EVENT,
  GAME_THEME_SKINS,
  getThemeSkin,
  loadGameModeSettings,
  resolveThemeRank,
  saveGameModeSettings,
  type GameModeSettings,
  type GameThemeId,
} from '../../features/gamification/gameMode/gameModeStore.ts';

type HunterTab = 'status' | 'quests' | 'dungeons' | 'legion' | 'shop' | 'replay';

export const HunterSystemView: React.FC = () => {
  const { firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid ?? null;
  const todayStr = getTodayDateString(settings?.timezone);

  const [tab, setTab] = useState<HunterTab>('status');
  const [hunter, setHunter] = useState<HunterSystemState>(() => loadHunterState(uid, todayStr));
  const [dungeonTitle, setDungeonTitle] = useState('');
  const [dungeonGrade, setDungeonGrade] = useState<GateGrade>('normal');
  const [soldierName, setSoldierName] = useState('');
  const [soldierOrigin, setSoldierOrigin] = useState('');
  const [soldierStat, setSoldierStat] = useState<HunterStatKey>('STR');
  const [todayTasksDone, setTodayTasksDone] = useState(0);
  const [todayExpensesCount, setTodayExpensesCount] = useState(0);
  const [replay, setReplay] = useState<ExecutiveReplaySummary | null>(null);
  const [replaySlide, setReplaySlide] = useState(0);
  const [gameMode, setGameMode] = useState<GameModeSettings>(() => loadGameModeSettings(uid));

  useEffect(() => {
    setGameMode(loadGameModeSettings(uid));
    const onGm = (e: Event) => {
      const detail = (e as CustomEvent<GameModeSettings>).detail;
      if (detail) setGameMode(detail);
    };
    window.addEventListener(GAME_MODE_EVENT, onGm);
    return () => window.removeEventListener(GAME_MODE_EVENT, onGm);
  }, [uid]);

  useEffect(() => {
    setHunter(loadHunterState(uid, todayStr));
  }, [uid, todayStr]);

  useEffect(() => {
    if (!gameMode.gameModeEnabled) return;
    let active = true;
    Promise.all([
      api.getTasks().catch(() => []),
      api.getExpenses().catch(() => []),
      api.getIncomes().catch(() => []),
      api.getFocusSessions().catch(() => []),
      api.getStudyMistakes().catch(() => []),
    ]).then(([tasks, expenses, incomes, sessions, mistakes]) => {
      if (!active) return;
      const doneTasks = tasks.filter(
        (t) => !t.deletedAt && t.status === 'completed' && String(t.updatedAt || '').startsWith(todayStr)
      ).length;
      const expCount = expenses.filter(
        (e) => !e.deletedAt && String(e.date || '').startsWith(todayStr)
      ).length;
      setTodayTasksDone(doneTasks);
      setTodayExpensesCount(expCount);
      setReplay(
        buildExecutiveReplaySummary({
          uid,
          focusSessions: sessions,
          incomes,
          expenses,
          mistakesResolvedCount: mistakes.filter((m) => (m as { resolved?: boolean }).resolved).length,
        })
      );
    });
    return () => {
      active = false;
    };
  }, [uid, todayStr, gameMode.gameModeEnabled]);

  const skin = useMemo(() => getThemeSkin(gameMode.activeTheme), [gameMode.activeTheme]);
  const rankInfo = useMemo(
    () => resolveThemeRank(hunter.totalPomodoros, skin.ranks),
    [hunter.totalPomodoros, skin.ranks]
  );

  // When Game Mode is OFF, render ONLY a clean minimal activation card (Requirement #3)
  if (!gameMode.gameModeEnabled) {
    return (
      <ThemeCard className="p-6 max-w-2xl mx-auto text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-500/15 text-slate-700 dark:text-slate-300">
          <Swords className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <ThemeBadge tone="neutral">Game Mode is OFF (Default)</ThemeBadge>
          <h2 className="text-lg font-bold">Game Mode is OFF (Default)</h2>
          <p className="text-xs opacity-75">
            FocusFlow stays clean and minimal until you activate Game Mode. All earned ranks, quests, and collectibles are preserved whenever you turn it OFF.
          </p>
        </div>
        <div className="flex justify-center">
          <ThemeButton
            variant="primary"
            onClick={() => {
              const next: GameModeSettings = {
                ...gameMode,
                gameModeEnabled: true,
                hasCompletedSetup: true,
              };
              saveGameModeSettings(uid, next);
              setGameMode(next);
              const nextSkin = getThemeSkin(next.activeTheme);
              emitSystemToast({
                themeId: next.activeTheme,
                headline: `${nextSkin.osTitle} Activated`,
                rewards: [nextSkin.name],
              });
            }}
          >
            <Sparkles className="h-4 w-4" /> Activate Game Mode
          </ThemeButton>
        </div>
      </ThemeCard>
    );
  }

  const xpCap = xpNeededForLevel(hunter.level);
  const xpPct = Math.min(100, Math.round((hunter.xp / xpCap) * 100));

  const handleAllocateStat = (stat: HunterStatKey) => {
    if (hunter.unspentStatPoints <= 0) return;
    const next = allocateHunterStat(uid, stat);
    setHunter(next);
    showToast(`${skin.systemTag} Allocated +1 ${stat}`, 'success');
  };

  const handleCreateDungeon = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dungeonTitle.trim()) return;
    const next = createHunterDungeon(uid, dungeonTitle, dungeonGrade);
    setHunter(next);
    setDungeonTitle('');
    showToast(`${skin.systemTag} Entered: "${dungeonTitle.trim()}"`, 'info');
  };

  const handleSummon = (name: string, origin: string, stat: HunterStatKey) => {
    const res = summonShadowSoldier(uid, name, origin, stat);
    setHunter(res.state);
    if (res.ok) {
      showToast(`${skin.systemTag} Summoned ${skin.allyLabel} "${name}" (+1 ${stat})`, 'success');
      setSoldierName('');
      setSoldierOrigin('');
    } else {
      showToast(res.reason || `Requires 1 ${skin.stoneLabel}.`, 'error');
    }
  };

  const handleUseLoot = (id: LootItemId) => {
    const res = useHunterLootItem(uid, id);
    setHunter(res.state);
    showToast(`${skin.systemTag} ${res.message}`, res.ok ? 'success' : 'info');
  };

  const handleLogManualDungeonCheckin = () => {
    const res = recordHunterPomodoroComplete(uid, skin.tabLabels.dungeons, todayStr);
    setHunter(res.state);
    showToast(`${skin.systemTag} +EXP & +25 ${skin.currencyLabel}`, 'success');
  };

  const soloBossName =
    hunter.weekendBoss.bossName === 'The Deadline'
      ? skin.bossDefaults.soloBossName
      : hunter.weekendBoss.bossName;
  const soloRewardItem =
    hunter.weekendBoss.rewardItem === "Vulcan's Armor"
      ? skin.bossDefaults.soloRewardItem
      : hunter.weekendBoss.rewardItem;
  const squadName =
    hunter.squadBoss.squadName === 'Shadow Vanguard'
      ? skin.bossDefaults.squadName
      : hunter.squadBoss.squadName;
  const squadBossName =
    hunter.squadBoss.bossName === 'Colossal Semester Gate'
      ? skin.bossDefaults.squadBossName
      : hunter.squadBoss.bossName;

  const bossHpRemaining = Math.max(
    0,
    hunter.weekendBoss.recommendedPomodoros - hunter.weekendBoss.damageDealtPomodoros
  );
  const bossPct = Math.min(
    100,
    Math.round((hunter.weekendBoss.damageDealtPomodoros / hunter.weekendBoss.recommendedPomodoros) * 100)
  );

  return (
    <div className="space-y-4">
      <ThemeCard
        className="p-5 border"
        style={{ borderColor: skin.borderHex }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className="rounded-xl p-2.5"
              style={{ backgroundColor: `${skin.accentHex}22`, color: skin.accentHex }}
            >
              <Swords className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold">{skin.osTitle}</h2>
              <p className="text-xs opacity-75">
                [{hunter.equippedTitle}] • {rankInfo.current.rank} • {rankInfo.current.title}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeBadge tone={rankInfo.current.badgeTone}>{rankInfo.current.rank}</ThemeBadge>
            <ThemeBadge tone="info">Lv.{hunter.level}</ThemeBadge>
            <ThemeBadge tone="warning">
              {hunter.coins} {skin.currencyLabel}
            </ThemeBadge>
            <ThemeBadge tone="accent">
              {hunter.soldiers.length} {skin.allyPluralLabel}
            </ThemeBadge>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
          <div className="rounded-xl border border-current/10 p-3">
            <div className="flex justify-between font-medium">
              <span>EXP (Lv.{hunter.level})</span>
              <span>
                {hunter.xp} / {xpCap} EXP
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-current/10">
              <div
                className="h-full transition-all"
                style={{ width: `${xpPct}%`, backgroundColor: skin.accentHex }}
              />
            </div>
          </div>

          <div className="rounded-xl border border-current/10 p-3">
            <div className="flex justify-between font-medium">
              <span>Rank Progression ({hunter.totalPomodoros} Pomodoros)</span>
              <span>
                {rankInfo.next
                  ? `${rankInfo.next.minPomodoros - hunter.totalPomodoros} to ${rankInfo.next.rank}`
                  : 'Max Rank'}
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-current/10">
              <div
                className="h-full transition-all"
                style={{ width: `${rankInfo.progressPct}%`, backgroundColor: skin.accentHex }}
              />
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-current/10 p-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <ThemeBadge tone="success">Game Mode: ON ({skin.name})</ThemeBadge>
            <select
              value={gameMode.activeTheme}
              onChange={(e) => {
                const next = { ...gameMode, activeTheme: e.target.value as GameThemeId };
                saveGameModeSettings(uid, next);
                setGameMode(next);
              }}
              className="ff-input"
              aria-label="Game Mode Theme Skin"
            >
              {GAME_THEME_SKINS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() => {
                const next = {
                  ...gameMode,
                  immersionLevel:
                    gameMode.immersionLevel === 'full' ? ('lite' as const) : ('full' as const),
                };
                saveGameModeSettings(uid, next);
                setGameMode(next);
              }}
            >
              Immersion: {gameMode.immersionLevel === 'full' ? 'Full' : 'Lite'}
            </ThemeButton>
          </div>
          <ThemeButton
            size="sm"
            variant="danger"
            onClick={() => {
              const next = {
                ...gameMode,
                gameModeEnabled: false,
                hasCompletedSetup: true,
              };
              saveGameModeSettings(uid, next);
              setGameMode(next);
              showToast('Game Mode turned OFF (all progress preserved).', 'info');
            }}
          >
            Turn Game Mode OFF
          </ThemeButton>
        </div>

        <div className="mt-4">
          <ThemeSegmentedControl<HunterTab>
            ariaLabel="Game Mode Sections"
            value={tab}
            onChange={setTab}
            wrap
            options={[
              { id: 'status', label: skin.tabLabels.status },
              { id: 'quests', label: skin.tabLabels.quests },
              { id: 'dungeons', label: skin.tabLabels.dungeons },
              { id: 'legion', label: skin.tabLabels.legion },
              { id: 'shop', label: skin.tabLabels.shop },
              { id: 'replay', label: skin.tabLabels.replay },
            ]}
          />
        </div>
      </ThemeCard>

      {tab === 'status' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Attributes</h3>
              <ThemeBadge tone={hunter.unspentStatPoints > 0 ? 'success' : 'neutral'}>
                {hunter.unspentStatPoints} Stat Points Available
              </ThemeBadge>
            </div>
            <div className="space-y-2 text-xs">
              {(Object.keys(HUNTER_STAT_DESCRIPTIONS) as HunterStatKey[]).map((key) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-current/10 p-2.5"
                >
                  <div>
                    <div className="font-semibold">
                      {key} ({HUNTER_STAT_DESCRIPTIONS[key].name}): {hunter.stats[key]}
                    </div>
                    <div className="opacity-70">{HUNTER_STAT_DESCRIPTIONS[key].effect}</div>
                  </div>
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    disabled={hunter.unspentStatPoints <= 0}
                    onClick={() => handleAllocateStat(key)}
                  >
                    <Plus className="h-3.5 w-3.5" /> +1
                  </ThemeButton>
                </div>
              ))}
            </div>
          </ThemeCard>

          <div className="space-y-4">
            <ThemeCard className="p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Crown className="h-4 w-4" style={{ color: skin.accentHex }} />
                {skin.name} Rank Ladder
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {skin.ranks.map((r) => {
                  const unlocked = hunter.totalPomodoros >= r.minPomodoros;
                  return (
                    <div
                      key={r.rank}
                      className={`rounded-xl border p-2.5 ${unlocked ? '' : 'border-current/10 opacity-60'}`}
                      style={
                        unlocked
                          ? { borderColor: skin.borderHex, backgroundColor: `${skin.accentHex}18` }
                          : undefined
                      }
                    >
                      <div className="font-bold" style={unlocked ? { color: skin.accentHex } : undefined}>
                        {r.rank}
                      </div>
                      <div className="font-medium truncate">{r.title}</div>
                      <div className="opacity-70">{r.minPomodoros} Pomodoros</div>
                    </div>
                  );
                })}
              </div>
            </ThemeCard>

            <ThemeCard className="p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <Bell className="h-4 w-4" style={{ color: skin.accentHex }} />
                  {skin.systemTag} Log
                </div>
                <ThemeButton size="sm" variant="secondary" onClick={handleLogManualDungeonCheckin}>
                  +1 Focus Clear
                </ThemeButton>
              </div>
              {hunter.notifications.length === 0 ? (
                <p className="text-xs opacity-70">
                  Complete a Pomodoro session in Focus Timer to receive live {skin.systemTag} alerts.
                </p>
              ) : (
                <div className="max-h-[200px] space-y-2 overflow-y-auto text-xs">
                  {hunter.notifications.slice(0, 6).map((n) => (
                    <div key={n.id} className="rounded-xl border border-current/10 p-2.5">
                      <div className="font-semibold" style={{ color: skin.accentHex }}>
                        {n.title.replace(/^\[System\]/i, skin.systemTag)}
                      </div>
                      {n.lines.map((line, i) => (
                        <div key={i} className="opacity-80">
                          {line}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </ThemeCard>
          </div>
        </div>
      )}

      {tab === 'quests' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Flame className="h-4 w-4" style={{ color: skin.accentHex }} />
                {skin.systemTag} Daily Quests — {todayStr}
              </div>
              <ThemeBadge tone="info">2x XP on All 4</ThemeBadge>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-current/10 p-3">
                <span>
                  {hunter.dailyQuests.pomodorosDone >= 4 ? '☑' : '☐'} Complete 4 Pomodoro sessions (
                  {Math.min(4, hunter.dailyQuests.pomodorosDone)}/4)
                </span>
                <ThemeBadge tone={hunter.dailyQuests.pomodorosDone >= 4 ? 'success' : 'neutral'}>
                  +100 XP
                </ThemeBadge>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-current/10 p-3">
                <span>
                  {todayExpensesCount >= 1 ? '☑' : '☐'} Log daily expenses ({todayExpensesCount} today)
                </span>
                <ThemeBadge tone={todayExpensesCount >= 1 ? 'success' : 'neutral'}>
                  +30 {skin.currencyLabel}
                </ThemeBadge>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-current/10 p-3">
                <span>
                  {hunter.dailyQuests.breakStretched ? '☑' : '☐'} Stretch during a focus break
                </span>
                {hunter.dailyQuests.breakStretched ? (
                  <ThemeBadge tone="success">+1 VIT Claimed</ThemeBadge>
                ) : (
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setHunter(markDailyStretchQuest(uid, todayStr));
                      showToast(`${skin.systemTag} Break stretch logged! +1 VIT`, 'success');
                    }}
                  >
                    Mark Done (+1 VIT)
                  </ThemeButton>
                )}
              </div>
              <div className="flex items-center justify-between rounded-xl border border-current/10 p-3">
                <span>
                  {todayTasksDone >= 1 ? '☑' : '☐'} Complete tasks today ({todayTasksDone} done)
                </span>
                <ThemeBadge tone={todayTasksDone >= 1 ? 'success' : 'neutral'}>
                  +1 {skin.stoneLabel}
                </ThemeBadge>
              </div>
            </div>
          </ThemeCard>

          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Skull className="h-4 w-4 text-rose-700 dark:text-rose-300" />
                {skin.systemTag} Boss Encounter
              </div>
              <ThemeBadge tone={hunter.weekendBoss.status === 'defeated' ? 'success' : 'danger'}>
                {rankInfo.current.rank} Raid
              </ThemeBadge>
            </div>
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs">
              <div className="font-semibold text-rose-700 dark:text-rose-300">
                Boss: "{soloBossName}"
              </div>
              <p className="mt-1 opacity-80">
                Recommended Power: {hunter.weekendBoss.recommendedPomodoros} Pomodoros • Reward: {soloRewardItem}
              </p>
              <div className="mt-2 flex justify-between font-medium">
                <span>
                  Damage Dealt: {hunter.weekendBoss.damageDealtPomodoros} /{' '}
                  {hunter.weekendBoss.recommendedPomodoros}
                </span>
                <span>{bossHpRemaining} remaining</span>
              </div>
              <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-current/10">
                <div className="h-full bg-rose-500 transition-all" style={{ width: `${bossPct}%` }} />
              </div>
            </div>

            <div className="rounded-xl border border-current/15 p-3 text-xs space-y-2" style={{ backgroundColor: `${skin.accentHex}12` }}>
              <div className="flex items-center justify-between">
                <span className="font-semibold" style={{ color: skin.accentHex }}>
                  Co-op Squad Raid: {squadBossName}
                </span>
                <ThemeButton
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setHunter(recordSquadBossHit(uid, 'You', 1));
                    showToast(`${skin.systemTag} Squad Boss hit! +1 damage dealt.`, 'success');
                  }}
                >
                  +1 Squad Hit
                </ThemeButton>
              </div>
              <div className="opacity-80">
                Squad "{squadName}" • {hunter.squadBoss.damageDealt} / {hunter.squadBoss.totalHpPomodoros} Pomodoros
              </div>
              {hunter.squadBoss.hitLog.slice(0, 3).map((h, i) => (
                <div key={i} className="text-[11px] opacity-75">
                  • {h.memberName} dealt {h.damage} Pomodoro damage
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-amber-700 dark:text-amber-300">
                  Penalty Zone (15m Recovery Sprint)
                </span>
                {hunter.penaltyZone.active ? (
                  <ThemeButton
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setHunter(completePenaltyZone(uid));
                      showToast(`${skin.systemTag} Penalty Zone cleared! Streak rescued (+50 XP).`, 'success');
                    }}
                  >
                    Complete 15m Sprint
                  </ThemeButton>
                ) : (
                  <ThemeButton
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setHunter(triggerPenaltyZone(uid));
                      showToast(`${skin.systemTag} Entered Penalty Zone: 15m Recovery Sprint active.`, 'info');
                    }}
                  >
                    Simulate Penalty
                  </ThemeButton>
                )}
              </div>
              <p className="opacity-80">
                {hunter.penaltyZone.active
                  ? hunter.penaltyZone.reason
                  : 'Inactive — missing a Daily Quest triggers a 15-minute Recovery Sprint instead of wiping your streak.'}
              </p>
            </div>
          </ThemeCard>
        </div>
      )}

      {tab === 'dungeons' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Shield className="h-4 w-4" style={{ color: skin.accentHex }} />
              {skin.tabLabels.dungeons}
            </div>
            <form onSubmit={handleCreateDungeon} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={dungeonTitle}
                onChange={(e) => setDungeonTitle(e.target.value)}
                placeholder="Project or exam challenge name..."
                className="ff-input flex-1 min-w-[180px]"
              />
              <select
                value={dungeonGrade}
                onChange={(e) => setDungeonGrade(e.target.value as GateGrade)}
                className="ff-input"
              >
                <option value="normal">Standard (4 Pomodoros)</option>
                <option value="hard">Hard (8 Pomodoros)</option>
                <option value="s_rank">Top Tier (12 Pomodoros)</option>
              </select>
              <ThemeButton type="submit" variant="primary" disabled={!dungeonTitle.trim()}>
                Open Challenge
              </ThemeButton>
            </form>
            <div className="space-y-2 text-xs">
              {hunter.dungeons.map((d) => (
                <div key={d.id} className="rounded-xl border border-current/10 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{d.title}</span>
                    <ThemeBadge
                      tone={
                        d.status === 'cleared'
                          ? 'success'
                          : d.grade === 's_rank'
                          ? 'danger'
                          : d.grade === 'hard'
                          ? 'info'
                          : 'neutral'
                      }
                    >
                      {d.status === 'cleared' ? 'CLEARED' : d.grade.toUpperCase()}
                    </ThemeBadge>
                  </div>
                  <div className="mt-1 opacity-75">
                    Progress: {d.completedPomodoros} / {d.targetPomodoros} Pomodoros
                  </div>
                </div>
              ))}
            </div>
          </ThemeCard>

          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Gift className="h-4 w-4 text-emerald-700 dark:text-emerald-300" />
              Inventory & Loot Drops
            </div>
            <div className="space-y-2 text-xs">
              {(Object.keys(LOOT_CATALOG) as LootItemId[]).map((id) => {
                const count = hunter.loot[id] || 0;
                const displayName = id === 'shadow_stone' ? skin.stoneLabel : LOOT_CATALOG[id].name;
                return (
                  <div
                    key={id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-current/10 p-2.5"
                  >
                    <div>
                      <div className="font-semibold">
                        {displayName} × {count}
                      </div>
                      <div className="opacity-70">{LOOT_CATALOG[id].effect}</div>
                    </div>
                    <ThemeButton
                      size="sm"
                      variant="secondary"
                      disabled={count <= 0 || id === 'shadow_stone'}
                      onClick={() => handleUseLoot(id)}
                    >
                      Use
                    </ThemeButton>
                  </div>
                );
              })}
            </div>
          </ThemeCard>
        </div>
      )}

      {tab === 'legion' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="h-4 w-4" style={{ color: skin.accentHex }} />
                Summon {skin.allyLabel}
              </div>
              <ThemeBadge tone="accent">
                {skin.stoneLabel}s: {hunter.loot.shadow_stone || 0}
              </ThemeBadge>
            </div>
            <div className="flex flex-wrap gap-2">
              {skin.presetAllies.map((p) => (
                <ThemeButton
                  key={p.name}
                  size="sm"
                  variant="secondary"
                  disabled={(hunter.loot.shadow_stone || 0) < 1}
                  onClick={() => handleSummon(p.name, p.origin, p.stat)}
                >
                  Summon {p.name} (+1 {p.stat})
                </ThemeButton>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!soldierName.trim()) return;
                handleSummon(soldierName, soldierOrigin || 'Personal Milestone', soldierStat);
              }}
              className="grid gap-2 sm:grid-cols-3 pt-2"
            >
              <input
                type="text"
                value={soldierName}
                onChange={(e) => setSoldierName(e.target.value)}
                placeholder={`${skin.allyLabel} name...`}
                className="ff-input"
              />
              <input
                type="text"
                value={soldierOrigin}
                onChange={(e) => setSoldierOrigin(e.target.value)}
                placeholder="Habit/task origin..."
                className="ff-input"
              />
              <select
                value={soldierStat}
                onChange={(e) => setSoldierStat(e.target.value as HunterStatKey)}
                className="ff-input"
              >
                {(Object.keys(HUNTER_STAT_DESCRIPTIONS) as HunterStatKey[]).map((k) => (
                  <option key={k} value={k}>
                    Bonus: +1 {k}
                  </option>
                ))}
              </select>
              <ThemeButton
                type="submit"
                variant="primary"
                disabled={(hunter.loot.shadow_stone || 0) < 1 || !soldierName.trim()}
              >
                Summon (1 {skin.stoneLabel})
              </ThemeButton>
            </form>
          </ThemeCard>

          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Users className="h-4 w-4" style={{ color: skin.accentHex }} />
              {skin.allyPluralLabel} ({hunter.soldiers.length})
            </div>
            {hunter.soldiers.length === 0 ? (
              <p className="text-xs opacity-70">
                No {skin.allyPluralLabel} summoned yet. Use a {skin.stoneLabel} on the left to unlock your first ally!
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 text-xs">
                {hunter.soldiers.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl border p-3"
                    style={{ borderColor: skin.borderHex, backgroundColor: `${skin.accentHex}14` }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold" style={{ color: skin.accentHex }}>
                        {s.name}
                      </span>
                      <ThemeBadge tone="accent">{s.rank}</ThemeBadge>
                    </div>
                    <div className="mt-1 opacity-80">Origin: {s.origin}</div>
                    <div className="mt-0.5 font-medium">
                      Bonus: +{s.bonusAmount} {s.bonusStat}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ThemeCard>
        </div>
      )}

      {tab === 'shop' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">{skin.currencyLabel} Shop & Streak Shields</h3>
              <ThemeBadge tone="warning">
                {hunter.coins} {skin.currencyLabel} Available
              </ThemeBadge>
            </div>
            <div className="space-y-2 text-xs">
              {(Object.keys(SHOP_CATALOG) as ShopItemId[]).map((id) => {
                const item = SHOP_CATALOG[id];
                const owned = hunter.shopInventory[id] || 0;
                const displayName = id === 'shadow_stone' ? skin.stoneLabel : item.name;
                return (
                  <div
                    key={id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-current/10 p-3"
                  >
                    <div>
                      <div className="font-semibold">
                        {displayName} (Owned: {owned})
                      </div>
                      <div className="opacity-70">{item.effect}</div>
                    </div>
                    <ThemeButton
                      size="sm"
                      variant="primary"
                      disabled={hunter.coins < item.priceCoins}
                      onClick={() => {
                        const res = buyHunterShopItem(uid, id);
                        setHunter(res.state);
                        showToast(res.message, res.ok ? 'success' : 'error');
                      }}
                    >
                      Buy ({item.priceCoins} {skin.currencyLabel})
                    </ThemeButton>
                  </div>
                );
              })}
            </div>
          </ThemeCard>

          <ThemeCard className="p-5 space-y-3">
            <h3 className="text-sm font-semibold">Equipable Titles (Leaderboard Flex)</h3>
            <div className="space-y-2 text-xs">
              {HUNTER_TITLES.map((t) => {
                const isEquipped = hunter.equippedTitle === t.label;
                return (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-current/10 p-3"
                  >
                    <div>
                      <div className="font-semibold">{t.label}</div>
                      <div className="opacity-70">{t.requirement}</div>
                    </div>
                    <ThemeButton
                      size="sm"
                      variant={isEquipped ? 'secondary' : 'primary'}
                      disabled={isEquipped}
                      onClick={() => {
                        setHunter(unlockAndEquipTitle(uid, t.label));
                        showToast(`Equipped title: [${t.label}]`, 'success');
                      }}
                    >
                      {isEquipped ? 'Equipped' : 'Equip'}
                    </ThemeButton>
                  </div>
                );
              })}
            </div>
          </ThemeCard>
        </div>
      )}

      {tab === 'replay' && replay && (
        <ThemeCard className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold">Sunday Executive Replay (Wrapped)</h3>
              <p className="text-xs opacity-75">
                100% deterministic weekly summary across Focus, Study, Finance & {skin.name} Rank.
              </p>
            </div>
            <ThemeBadge tone="accent">Slide {replaySlide + 1} / 5</ThemeBadge>
          </div>
          {(() => {
            const slides = [
              {
                title: 'Peak Focus Hour',
                value: replay.peakFocusHour,
                sub: `${replay.totalFocusMinutes} total focus minutes logged`,
              },
              {
                title: 'Top Subject / Focus Area',
                value: replay.topSubjectOrTask,
                sub: 'Highest time investment this period',
              },
              {
                title: 'Net Cashflow Saved',
                value: `₹${(replay.moneySavedPaise / 100).toFixed(0)}`,
                sub: 'Income minus logged expenses',
              },
              {
                title: 'Mistakes Resolved',
                value: `${replay.mistakesResolvedCount} Resolved`,
                sub: 'Converted into active mastery',
              },
              {
                title: `${skin.name} Standing`,
                value: `${rankInfo.current.rank} (${rankInfo.current.title})`,
                sub: `Lv.${replay.hunterLevel} • Title: [${hunter.equippedTitle}]`,
              },
            ];
            const current = slides[replaySlide] || slides[0];
            return (
              <div
                className="rounded-2xl border p-6 text-center space-y-2"
                style={{ borderColor: skin.borderHex, backgroundColor: `${skin.accentHex}14` }}
              >
                <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: skin.accentHex }}>
                  {current.title}
                </div>
                <div className="text-2xl font-extrabold">{current.value}</div>
                <div className="text-xs opacity-80">{current.sub}</div>
              </div>
            );
          })()}
          <div className="flex justify-between">
            <ThemeButton
              size="sm"
              variant="secondary"
              disabled={replaySlide === 0}
              onClick={() => setReplaySlide((s) => Math.max(0, s - 1))}
            >
              Previous Slide
            </ThemeButton>
            <ThemeButton
              size="sm"
              variant="primary"
              disabled={replaySlide === 4}
              onClick={() => setReplaySlide((s) => Math.min(4, s + 1))}
            >
              Next Slide
            </ThemeButton>
          </div>
        </ThemeCard>
      )}
    </div>
  );
};
