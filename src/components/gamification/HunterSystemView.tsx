import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bell,
  CheckCircle2,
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
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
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
  getThemeSkin,
  loadGameModeSettings,
  resolveThemeRank,
  saveGameModeSettings,
  type GameModeSettings,
  type GameThemeId,
} from '../../features/gamification/gameMode/gameModeStore.ts';
import {
  resolveWorldPresentation,
  type WorldTabId,
} from '../../features/gamification/worlds/worldRegistry.ts';
import {
  getWorldMotionProfile,
  shouldTriggerEventAnimation,
} from '../../features/gamification/worlds/worldMotion.ts';
import { WorldHeroBanner } from './worlds/WorldHeroBanner.tsx';

export const HunterSystemView: React.FC = () => {
  const { firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid ?? null;
  const todayStr = getTodayDateString(settings?.timezone);
  const reducedMotion = Boolean(useReducedMotion());
  const motionProfile = useMemo(() => getWorldMotionProfile(reducedMotion), [reducedMotion]);

  const [tab, setTab] = useState<WorldTabId>('status');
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

  // Event-driven confirmed animation state (never optimistic, never replayed on refresh)
  const lastAnimatedEventRef = useRef<string | null>(null);
  const actionLockRef = useRef<boolean>(false);
  const [recentStatPulse, setRecentStatPulse] = useState<HunterStatKey | null>(null);
  const [confirmedBanner, setConfirmedBanner] = useState<{
    key: string;
    label: string;
    detail: string;
  } | null>(null);

  const triggerConfirmedBanner = (eventKey: string, label: string, detail: string) => {
    if (!shouldTriggerEventAnimation(lastAnimatedEventRef.current, eventKey)) return;
    lastAnimatedEventRef.current = eventKey;
    setConfirmedBanner({ key: eventKey, label, detail });
    window.setTimeout(() => {
      setConfirmedBanner((prev) => (prev?.key === eventKey ? null : prev));
    }, 3200);
  };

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
        (t) =>
          !t.deletedAt &&
          t.status === 'completed' &&
          String(t.updatedAt || '').startsWith(todayStr)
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
          mistakesResolvedCount: mistakes.filter((m) => (m as { resolved?: boolean }).resolved)
            .length,
        })
      );
    });
    return () => {
      active = false;
    };
  }, [uid, todayStr, gameMode.gameModeEnabled]);

  const skin = useMemo(() => getThemeSkin(gameMode.activeTheme), [gameMode.activeTheme]);
  const world = useMemo(
    () => resolveWorldPresentation(gameMode.activeTheme),
    [gameMode.activeTheme]
  );
  const rankInfo = useMemo(
    () => resolveThemeRank(hunter.totalPomodoros, skin.ranks),
    [hunter.totalPomodoros, skin.ranks]
  );

  // Default-OFF clean minimal gate (zero extra reads, zero RPG clutter)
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
            FocusFlow stays clean and minimal until you activate Game Mode. All earned ranks,
            quests, and collectibles are preserved whenever you turn it OFF.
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
  const currentMetaphor = world.tabMetaphors[tab];

  const handleAllocateStat = (stat: HunterStatKey) => {
    if (hunter.unspentStatPoints <= 0) return;
    const prevVal = hunter.stats[stat];
    const next = allocateHunterStat(uid, stat);
    setHunter(next);
    if (next.stats[stat] > prevVal) {
      setRecentStatPulse(stat);
      window.setTimeout(() => {
        setRecentStatPulse((cur) => (cur === stat ? null : cur));
      }, 900);
      triggerConfirmedBanner(
        `stat_${stat}_${next.stats[stat]}_${next.updatedAt}`,
        `${skin.systemTag} Attribute Upgraded`,
        `${stat} increased to ${next.stats[stat]}`
      );
      showToast(`${skin.systemTag} Allocated +1 ${stat}`, 'success');
    }
  };

  const handleCreateDungeon = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dungeonTitle.trim()) return;
    const title = dungeonTitle.trim();
    const next = createHunterDungeon(uid, title, dungeonGrade);
    setHunter(next);
    setDungeonTitle('');
    triggerConfirmedBanner(
      `gate_${next.dungeons[0]?.id || Date.now()}`,
      `${skin.systemTag} Gate Opened`,
      `"${title}" (${dungeonGrade.toUpperCase()}) is now active`
    );
    showToast(`${skin.systemTag} Entered: "${title}"`, 'info');
  };

  const handleSummon = (name: string, origin: string, stat: HunterStatKey) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const res = summonShadowSoldier(uid, name, origin, stat);
      setHunter(res.state);
      if (res.ok) {
        triggerConfirmedBanner(
          `summon_${res.state.soldiers[0]?.id || Date.now()}`,
          `${skin.systemTag} ${skin.allyLabel} Summoned`,
          `${name} joined your ${skin.allyPluralLabel} (+1 ${stat})`
        );
        showToast(`${skin.systemTag} Summoned ${skin.allyLabel} "${name}" (+1 ${stat})`, 'success');
        setSoldierName('');
        setSoldierOrigin('');
      } else {
        showToast(res.reason || `Requires 1 ${skin.stoneLabel}.`, 'error');
      }
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleUseLoot = (id: LootItemId) => {
    const res = useHunterLootItem(uid, id);
    setHunter(res.state);
    if (res.ok) {
      triggerConfirmedBanner(
        `loot_${id}_${res.state.updatedAt}`,
        `${skin.systemTag} Relic Activated`,
        res.message
      );
    }
    showToast(`${skin.systemTag} ${res.message}`, res.ok ? 'success' : 'info');
  };

  const handleLogManualDungeonCheckin = () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const prevRank = rankInfo.current.rank;
      const res = recordHunterPomodoroComplete(uid, skin.tabLabels.dungeons, todayStr);
      setHunter(res.state);
      const nextRank = resolveThemeRank(res.state.totalPomodoros, skin.ranks).current;
      const rankedUp = nextRank.rank !== prevRank;
      triggerConfirmedBanner(
        res.latestNotification.id,
        rankedUp
          ? `${skin.systemTag} Rank Promoted: ${nextRank.rank}!`
          : `${skin.systemTag} Focus Session Cleared`,
        rankedUp
          ? `Ascended from ${prevRank} to ${nextRank.rank} (${nextRank.title})`
          : res.latestNotification.lines.slice(1).join(' • ')
      );
      showToast(`${skin.systemTag} +EXP & +25 ${skin.currencyLabel}`, 'success');
    } finally {
      actionLockRef.current = false;
    }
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
    Math.round(
      (hunter.weekendBoss.damageDealtPomodoros / hunter.weekendBoss.recommendedPomodoros) * 100
    )
  );
  const squadBossPct = Math.min(
    100,
    Math.round((hunter.squadBoss.damageDealt / Math.max(1, hunter.squadBoss.totalHpPomodoros)) * 100)
  );

  return (
    <motion.div
      key={world.worldId}
      initial={motionProfile.worldEnter.initial}
      animate={motionProfile.worldEnter.animate}
      transition={motionProfile.worldEnter.transition}
      className="space-y-4"
    >
      {/* Cinematic Layered World Hero & In-World Tab Rail */}
      <WorldHeroBanner
        skin={skin}
        world={world}
        gameMode={gameMode}
        rankCurrent={rankInfo.current}
        rankNext={rankInfo.next}
        rankProgressPct={rankInfo.progressPct}
        level={hunter.level}
        xp={hunter.xp}
        xpCap={xpCap}
        xpPct={xpPct}
        totalPomodoros={hunter.totalPomodoros}
        coins={hunter.coins}
        soldiersCount={hunter.soldiers.length}
        equippedTitle={hunter.equippedTitle}
        activeTab={tab}
        reducedMotion={reducedMotion}
        onSelectTab={setTab}
        onChangeTheme={(themeId: GameThemeId) => {
          const next = { ...gameMode, activeTheme: themeId };
          saveGameModeSettings(uid, next);
          setGameMode(next);
        }}
        onToggleImmersion={() => {
          const next = {
            ...gameMode,
            immersionLevel:
              gameMode.immersionLevel === 'full' ? ('lite' as const) : ('full' as const),
          };
          saveGameModeSettings(uid, next);
          setGameMode(next);
        }}
        onTurnOff={() => {
          const next = {
            ...gameMode,
            gameModeEnabled: false,
            hasCompletedSetup: true,
          };
          saveGameModeSettings(uid, next);
          setGameMode(next);
          showToast('Game Mode turned OFF (all progress preserved).', 'info');
        }}
      />

      {/* Event-Driven Confirmed Feedback Strip (Accessible Live Region) */}
      <div aria-live="polite" aria-atomic="true">
        <AnimatePresence>
          {confirmedBanner && (
            <motion.div
              key={confirmedBanner.key}
              initial={motionProfile.confirmPulse.initial}
              animate={motionProfile.confirmPulse.animate}
              exit={motionProfile.confirmPulse.exit}
              transition={motionProfile.confirmPulse.transition}
              className="flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs text-slate-100 shadow-lg"
              style={{
                backgroundColor: world.palette.surfaceElevated,
                borderColor: world.palette.borderActive,
              }}
            >
              <div className="flex items-center gap-2.5">
                <CheckCircle2
                  className="h-4 w-4 shrink-0"
                  style={{ color: world.palette.primaryAccent }}
                />
                <div>
                  <span className="font-mono font-bold" style={{ color: world.palette.primaryAccent }}>
                    {confirmedBanner.label}:
                  </span>{' '}
                  <span className="text-slate-200">{confirmedBanner.detail}</span>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Section Chamber Header (Unique per Tab & World) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold tracking-widest"
              style={{
                borderColor: world.palette.borderActive,
                color: world.palette.primaryAccent,
                backgroundColor: `${world.palette.primaryAccent}14`,
              }}
            >
              {currentMetaphor.badgeText}
            </span>
            <h3 className="text-sm sm:text-base font-bold">{currentMetaphor.heading}</h3>
          </div>
          <p className="mt-0.5 text-xs opacity-75">{currentMetaphor.subtitle}</p>
        </div>
      </div>

      {/* Distinct Tab Compositions with Accessible Motion */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${world.worldId}-${tab}`}
          role="tabpanel"
          initial={motionProfile.tabPanel.initial}
          animate={motionProfile.tabPanel.animate}
          exit={motionProfile.tabPanel.exit}
          transition={motionProfile.tabPanel.transition}
        >
          {/* TAB 1: STATUS & STATS — Asymmetric Dossier + Ascending Rank Monument */}
          {tab === 'status' && (
            <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-4`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[11px] tracking-widest text-slate-400">
                      ATTRIBUTES DOSSIER
                    </div>
                    <h4 className="text-base font-bold text-white">Core Parameters</h4>
                  </div>
                  <span
                    className="rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums"
                    style={{
                      borderColor:
                        hunter.unspentStatPoints > 0
                          ? world.palette.borderActive
                          : 'rgba(255,255,255,0.12)',
                      color:
                        hunter.unspentStatPoints > 0 ? world.palette.primaryAccent : '#94A3B8',
                      backgroundColor:
                        hunter.unspentStatPoints > 0
                          ? `${world.palette.primaryAccent}1A`
                          : 'rgba(255,255,255,0.04)',
                    }}
                  >
                    {hunter.unspentStatPoints} Points Available
                  </span>
                </div>

                <div className="space-y-2.5">
                  {(Object.keys(HUNTER_STAT_DESCRIPTIONS) as HunterStatKey[]).map((key) => {
                    const val = hunter.stats[key];
                    const barPct = Math.min(100, Math.round((val / 30) * 100));
                    const pulsing = recentStatPulse === key;
                    return (
                      <div
                        key={key}
                        className="rounded-xl border p-3 transition-colors"
                        style={{
                          borderColor: pulsing
                            ? world.palette.borderActive
                            : 'rgba(255,255,255,0.1)',
                          backgroundColor: pulsing
                            ? `${world.palette.primaryAccent}1C`
                            : 'rgba(255,255,255,0.03)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 text-xs font-bold text-white">
                              <span
                                className="font-mono"
                                style={{ color: world.palette.primaryAccent }}
                              >
                                {key}
                              </span>
                              <span>{HUNTER_STAT_DESCRIPTIONS[key].name}</span>
                              <span className="tabular-nums text-slate-200">— {val}</span>
                              {pulsing && (
                                <span
                                  className="font-mono text-[11px] font-bold"
                                  style={{ color: world.palette.goldAccent }}
                                >
                                  +1
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {HUNTER_STAT_DESCRIPTIONS[key].effect}
                            </div>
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
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full transition-[width] duration-300"
                            style={{
                              width: `${barPct}%`,
                              backgroundColor: world.palette.primaryAccent,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4">
                {/* Ascending Rank Monument */}
                <div
                  className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                  style={{ borderColor: world.palette.borderSubtle }}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-bold text-white">
                      <Crown className="h-4 w-4" style={{ color: world.palette.goldAccent }} />
                      <span>{skin.name} Rank Monument</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {hunter.totalPomodoros} Pomodoros
                    </span>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    {skin.ranks.map((r) => {
                      const isCurrent = r.rank === rankInfo.current.rank;
                      const unlocked = hunter.totalPomodoros >= r.minPomodoros;
                      return (
                        <div
                          key={r.rank}
                          className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                          style={{
                            borderColor: isCurrent
                              ? world.palette.borderActive
                              : unlocked
                              ? 'rgba(255,255,255,0.14)'
                              : 'rgba(255,255,255,0.06)',
                            backgroundColor: isCurrent
                              ? `${world.palette.primaryAccent}22`
                              : unlocked
                              ? 'rgba(255,255,255,0.04)'
                              : 'transparent',
                            opacity: unlocked ? 1 : 0.55,
                          }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="font-mono font-bold shrink-0"
                              style={{
                                color: isCurrent
                                  ? world.palette.goldAccent
                                  : unlocked
                                  ? world.palette.primaryAccent
                                  : '#94A3B8',
                              }}
                            >
                              {r.rank}
                            </span>
                            <span className="truncate font-medium text-slate-100">{r.title}</span>
                          </div>
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                            {isCurrent ? 'CURRENT' : `${r.minPomodoros}p`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* System Transmission Log */}
                <div
                  className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                  style={{ borderColor: world.palette.borderSubtle }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-white">
                      <Bell className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                      <span>{skin.systemTag} Transmissions</span>
                    </div>
                    <ThemeButton size="sm" variant="primary" onClick={handleLogManualDungeonCheckin}>
                      +1 Focus Clear
                    </ThemeButton>
                  </div>
                  {hunter.notifications.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Complete a Pomodoro session in Focus Timer to receive live {skin.systemTag}{' '}
                      transmissions.
                    </p>
                  ) : (
                    <div className="max-h-[180px] space-y-2 overflow-y-auto pr-1 text-xs">
                      {hunter.notifications.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className="rounded-lg border border-white/10 bg-black/30 p-2.5"
                        >
                          <div
                            className="font-mono font-semibold"
                            style={{ color: world.palette.primaryAccent }}
                          >
                            {n.title.replace(/^\[System\]/i, skin.systemTag)}
                          </div>
                          {n.lines.map((line, i) => (
                            <div key={i} className="text-slate-300">
                              {line}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: DAILY QUESTS & BOSS — Mission Briefing Chamber */}
          {tab === 'quests' && (
            <div className="space-y-4">
              {/* Featured Boss Encounter Warboard */}
              <div
                className={`${world.frameClassName} p-5 text-slate-100 grid gap-4 lg:grid-cols-[1.3fr_1fr]`}
                style={{ borderColor: 'rgba(244, 63, 94, 0.38)' }}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Skull className="h-5 w-5 text-rose-400" />
                      <span className="font-mono text-xs font-bold tracking-widest text-rose-300">
                        {skin.systemTag} WEEKEND BOSS ENCOUNTER
                      </span>
                    </div>
                    <ThemeBadge
                      tone={hunter.weekendBoss.status === 'defeated' ? 'success' : 'danger'}
                    >
                      {hunter.weekendBoss.status === 'defeated'
                        ? 'DEFEATED'
                        : `${rankInfo.current.rank} RAID`}
                    </ThemeBadge>
                  </div>

                  <div>
                    <h4 className="text-lg font-extrabold text-white">"{soloBossName}"</h4>
                    <p className="text-xs text-slate-300">
                      Recommended Power: {hunter.weekendBoss.recommendedPomodoros} Pomodoros •
                      Reward: <span className="text-amber-300 font-semibold">{soloRewardItem}</span>
                    </p>
                  </div>

                  <div className="space-y-1.5 text-xs tabular-nums">
                    <div className="flex justify-between font-semibold text-slate-200">
                      <span>
                        Boss HP Progress: {hunter.weekendBoss.damageDealtPomodoros} /{' '}
                        {hunter.weekendBoss.recommendedPomodoros}
                      </span>
                      <span className="text-rose-300">{bossHpRemaining} remaining</span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-rose-600 to-amber-400 transition-[width] duration-300"
                        style={{ width: `${bossPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                {/* Co-op Squad Raid Panel */}
                <div
                  className="rounded-xl border p-4 space-y-2.5 text-xs"
                  style={{
                    borderColor: world.palette.borderSubtle,
                    backgroundColor: `${world.palette.primaryAccent}12`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="font-mono font-bold"
                      style={{ color: world.palette.primaryAccent }}
                    >
                      CO-OP SQUAD RAID
                    </span>
                    <ThemeButton
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const next = recordSquadBossHit(uid, 'You', 1);
                        setHunter(next);
                        triggerConfirmedBanner(
                          `squad_hit_${next.squadBoss.damageDealt}_${next.updatedAt}`,
                          `${skin.systemTag} Squad Strike Confirmed`,
                          `Dealt +1 Pomodoro damage to ${squadBossName}`
                        );
                        showToast(`${skin.systemTag} Squad Boss hit! +1 damage dealt.`, 'success');
                      }}
                    >
                      +1 Squad Hit
                    </ThemeButton>
                  </div>
                  <div className="font-bold text-white">{squadBossName}</div>
                  <div className="text-slate-300 tabular-nums">
                    Squad "{squadName}" • {hunter.squadBoss.damageDealt} /{' '}
                    {hunter.squadBoss.totalHpPomodoros} Pomodoros ({squadBossPct}%)
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full transition-[width] duration-300"
                      style={{
                        width: `${squadBossPct}%`,
                        backgroundColor: world.palette.primaryAccent,
                      }}
                    />
                  </div>
                  {hunter.squadBoss.hitLog.slice(0, 2).map((h, i) => (
                    <div key={i} className="text-[11px] text-slate-300">
                      • {h.memberName} dealt {h.damage} Pomodoro damage
                    </div>
                  ))}
                </div>
              </div>

              {/* Daily Directives Log + Penalty Protocol */}
              <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                <div
                  className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                  style={{ borderColor: world.palette.borderSubtle }}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm font-bold text-white">
                      <Flame className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                      <span>Daily Directives — {todayStr}</span>
                    </div>
                    <ThemeBadge tone="info">2x XP on All 4</ThemeBadge>
                  </div>

                  <div className="space-y-2 text-xs">
                    {[
                      {
                        done: hunter.dailyQuests.pomodorosDone >= 4,
                        text: `Complete 4 Pomodoro sessions (${Math.min(4, hunter.dailyQuests.pomodorosDone)}/4)`,
                        reward: '+100 XP',
                      },
                      {
                        done: todayExpensesCount >= 1,
                        text: `Log daily expenses (${todayExpensesCount} today)`,
                        reward: `+30 ${skin.currencyLabel}`,
                      },
                      {
                        done: todayTasksDone >= 1,
                        text: `Complete tasks today (${todayTasksDone} done)`,
                        reward: `+1 ${skin.stoneLabel}`,
                      },
                    ].map((q, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3"
                        style={{
                          borderColor: q.done
                            ? 'rgba(16, 185, 129, 0.4)'
                            : 'rgba(255,255,255,0.1)',
                          backgroundColor: q.done
                            ? 'rgba(16, 185, 129, 0.1)'
                            : 'rgba(255,255,255,0.03)',
                        }}
                      >
                        <span className={q.done ? 'text-emerald-200 font-medium' : 'text-slate-200'}>
                          {q.done ? '☑' : '☐'} {q.text}
                        </span>
                        <ThemeBadge tone={q.done ? 'success' : 'neutral'}>{q.reward}</ThemeBadge>
                      </div>
                    ))}

                    <div
                      className="flex items-center justify-between gap-2 rounded-xl border px-3.5 py-3"
                      style={{
                        borderColor: hunter.dailyQuests.breakStretched
                          ? 'rgba(16, 185, 129, 0.4)'
                          : 'rgba(255,255,255,0.1)',
                        backgroundColor: hunter.dailyQuests.breakStretched
                          ? 'rgba(16, 185, 129, 0.1)'
                          : 'rgba(255,255,255,0.03)',
                      }}
                    >
                      <span
                        className={
                          hunter.dailyQuests.breakStretched
                            ? 'text-emerald-200 font-medium'
                            : 'text-slate-200'
                        }
                      >
                        {hunter.dailyQuests.breakStretched ? '☑' : '☐'} Stretch during a focus break
                      </span>
                      {hunter.dailyQuests.breakStretched ? (
                        <ThemeBadge tone="success">+1 VIT Claimed</ThemeBadge>
                      ) : (
                        <ThemeButton
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            const next = markDailyStretchQuest(uid, todayStr);
                            setHunter(next);
                            triggerConfirmedBanner(
                              `stretch_${todayStr}`,
                              `${skin.systemTag} Directive Cleared`,
                              'Break stretch recorded (+1 VIT)'
                            );
                            showToast(`${skin.systemTag} Break stretch logged! +1 VIT`, 'success');
                          }}
                        >
                          Mark Done (+1 VIT)
                        </ThemeButton>
                      )}
                    </div>
                  </div>
                </div>

                {/* Penalty Zone Recovery Protocol */}
                <div
                  className={`${world.frameClassName} p-5 text-slate-100 flex flex-col justify-between gap-4`}
                  style={{ borderColor: 'rgba(245, 158, 11, 0.35)' }}
                >
                  <div className="space-y-2">
                    <span className="font-mono text-[11px] font-bold tracking-widest text-amber-300">
                      RECOVERY PROTOCOL
                    </span>
                    <h4 className="text-base font-bold text-white">
                      Penalty Zone (15m Recovery Sprint)
                    </h4>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {hunter.penaltyZone.active
                        ? hunter.penaltyZone.reason
                        : 'Inactive — missing a Daily Quest triggers a 15-minute Recovery Sprint instead of wiping your streak.'}
                    </p>
                  </div>
                  <div>
                    {hunter.penaltyZone.active ? (
                      <ThemeButton
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          const next = completePenaltyZone(uid);
                          setHunter(next);
                          triggerConfirmedBanner(
                            `penalty_clear_${next.updatedAt}`,
                            `${skin.systemTag} Penalty Zone Cleared`,
                            'Streak rescued (+50 XP)'
                          );
                          showToast(
                            `${skin.systemTag} Penalty Zone cleared! Streak rescued (+50 XP).`,
                            'success'
                          );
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
                          showToast(
                            `${skin.systemTag} Entered Penalty Zone: 15m Recovery Sprint active.`,
                            'info'
                          );
                        }}
                      >
                        Simulate Penalty
                      </ThemeButton>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: DUNGEONS & LOOT — Spatial Gate Portal Nodes + Relic Vault */}
          {tab === 'dungeons' && (
            <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-4`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Shield className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                  <span>{skin.tabLabels.dungeons} — Active Portals</span>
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
                    <option value="normal">Standard Gate (4 Pomodoros)</option>
                    <option value="hard">Hard Gate (8 Pomodoros)</option>
                    <option value="s_rank">Top Tier Gate (12 Pomodoros)</option>
                  </select>
                  <ThemeButton type="submit" variant="primary" disabled={!dungeonTitle.trim()}>
                    Open Challenge
                  </ThemeButton>
                </form>

                <div className="grid gap-3 sm:grid-cols-2 text-xs">
                  {hunter.dungeons.map((d) => {
                    const pct = Math.min(
                      100,
                      Math.round((d.completedPomodoros / Math.max(1, d.targetPomodoros)) * 100)
                    );
                    const gateAccent =
                      d.status === 'cleared'
                        ? '#10B981'
                        : d.grade === 's_rank'
                        ? '#F43F5E'
                        : d.grade === 'hard'
                        ? '#38BDF8'
                        : '#94A3B8';
                    return (
                      <div
                        key={d.id}
                        className="rounded-xl border p-3.5 space-y-2.5"
                        style={{
                          borderColor: `${gateAccent}55`,
                          backgroundColor: `${gateAccent}12`,
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-white leading-snug">{d.title}</span>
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
                        <div className="space-y-1 tabular-nums">
                          <div className="flex justify-between text-[11px] text-slate-300">
                            <span>Portal Clearance</span>
                            <span>
                              {d.completedPomodoros} / {d.targetPomodoros}p ({pct}%)
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full transition-[width] duration-300"
                              style={{ width: `${pct}%`, backgroundColor: gateAccent }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Relic & Loot Vault */}
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Gift className="h-4 w-4 text-emerald-400" />
                  <span>Relic & Loot Vault</span>
                </div>
                <div className="space-y-2 text-xs">
                  {(Object.keys(LOOT_CATALOG) as LootItemId[]).map((id) => {
                    const count = hunter.loot[id] || 0;
                    const displayName =
                      id === 'shadow_stone' ? skin.stoneLabel : LOOT_CATALOG[id].name;
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 p-3"
                      >
                        <div>
                          <div className="font-bold text-slate-100 tabular-nums">
                            {displayName} × {count}
                          </div>
                          <div className="text-[11px] text-slate-400">{LOOT_CATALOG[id].effect}</div>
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
              </div>
            </div>
          )}

          {/* TAB 4: SHADOW LEGION — Summoning Altar + Obsidian Plinth Archive */}
          {tab === 'legion' && (
            <div className="space-y-4">
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Sparkles className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                    <span>Summoning Altar — Extract {skin.allyLabel}</span>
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
                  className="grid gap-2 sm:grid-cols-4 pt-1"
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
              </div>

              {/* Plinth Roster Hall */}
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Users className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                  <span>
                    {skin.allyPluralLabel} Plinth Hall ({hunter.soldiers.length})
                  </span>
                </div>
                {hunter.soldiers.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/15 bg-black/25 p-8 text-center space-y-1.5">
                    <div className="font-mono text-xs font-bold tracking-widest text-slate-400">
                      ARCHIVE EMPTY
                    </div>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      No {skin.allyPluralLabel} have been summoned yet. Earn a {skin.stoneLabel} via
                      Pomodoros or Daily Quests and extract your first ally above.
                    </p>
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                    {hunter.soldiers.map((s) => (
                      <div
                        key={s.id}
                        className="relative overflow-hidden rounded-xl border p-4 space-y-2"
                        style={{
                          borderColor: world.palette.borderActive,
                          background: `linear-gradient(180deg, ${world.palette.primaryAccent}1C 0%, rgba(5,8,20,0.82) 100%)`,
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-sm font-extrabold"
                            style={{ color: world.palette.primaryAccent }}
                          >
                            {s.name}
                          </span>
                          <ThemeBadge tone="accent">{s.rank}</ThemeBadge>
                        </div>
                        <div className="text-slate-300">Origin: {s.origin}</div>
                        <div className="pt-1 border-t border-white/10 font-mono text-[11px] font-bold text-amber-300">
                          PASSIVE: +{s.bonusAmount} {s.bonusStat}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 5: SHOP & TITLES — Relic Exchange + Title Crest Gallery */}
          {tab === 'shop' && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-white">
                    {skin.currencyLabel} Relic Exchange
                  </h4>
                  <span
                    className="rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums"
                    style={{
                      borderColor: `${world.palette.goldAccent}66`,
                      backgroundColor: `${world.palette.goldAccent}18`,
                      color: world.palette.goldAccent,
                    }}
                  >
                    {hunter.coins} {skin.currencyLabel}
                  </span>
                </div>
                <div className="space-y-2.5 text-xs">
                  {(Object.keys(SHOP_CATALOG) as ShopItemId[]).map((id) => {
                    const item = SHOP_CATALOG[id];
                    const owned = hunter.shopInventory[id] || 0;
                    const displayName = id === 'shadow_stone' ? skin.stoneLabel : item.name;
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-3.5"
                      >
                        <div>
                          <div className="font-bold text-white">
                            {displayName}{' '}
                            <span className="font-normal text-slate-400 tabular-nums">
                              (Owned: {owned})
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">{item.effect}</div>
                        </div>
                        <ThemeButton
                          size="sm"
                          variant="primary"
                          disabled={hunter.coins < item.priceCoins}
                          onClick={() => {
                            if (actionLockRef.current) return;
                            actionLockRef.current = true;
                            try {
                              const res = buyHunterShopItem(uid, id);
                              setHunter(res.state);
                              if (res.ok) {
                                triggerConfirmedBanner(
                                  `shop_${id}_${res.state.updatedAt}`,
                                  `${skin.systemTag} Acquisition Confirmed`,
                                  res.message
                                );
                              }
                              showToast(res.message, res.ok ? 'success' : 'error');
                            } finally {
                              actionLockRef.current = false;
                            }
                          }}
                        >
                          Buy ({item.priceCoins})
                        </ThemeButton>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <h4 className="text-sm font-bold text-white">Title Crest Gallery</h4>
                <div className="space-y-2.5 text-xs">
                  {HUNTER_TITLES.map((t) => {
                    const isEquipped = hunter.equippedTitle === t.label;
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-3 rounded-xl border p-3.5"
                        style={{
                          borderColor: isEquipped
                            ? world.palette.borderActive
                            : 'rgba(255,255,255,0.1)',
                          backgroundColor: isEquipped
                            ? `${world.palette.primaryAccent}1E`
                            : 'rgba(0,0,0,0.28)',
                        }}
                      >
                        <div>
                          <div className="font-bold text-white">[{t.label}]</div>
                          <div className="mt-0.5 text-[11px] text-slate-400">{t.requirement}</div>
                        </div>
                        <ThemeButton
                          size="sm"
                          variant={isEquipped ? 'secondary' : 'primary'}
                          disabled={isEquipped}
                          onClick={() => {
                            const next = unlockAndEquipTitle(uid, t.label);
                            setHunter(next);
                            triggerConfirmedBanner(
                              `title_${t.id}_${next.updatedAt}`,
                              `${skin.systemTag} Title Equipped`,
                              `Active crest updated to [${t.label}]`
                            );
                            showToast(`Equipped title: [${t.label}]`, 'success');
                          }}
                        >
                          {isEquipped ? 'Equipped' : 'Equip'}
                        </ThemeButton>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: SUNDAY REPLAY — Chronicle of the Week */}
          {tab === 'replay' && (
            <div
              className={`${world.frameClassName} p-6 text-slate-100 space-y-5`}
              style={{ borderColor: world.palette.borderSubtle }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span
                    className="font-mono text-[11px] font-bold tracking-widest"
                    style={{ color: world.palette.primaryAccent }}
                  >
                    DETERMINISTIC WEEKLY ARCHIVE
                  </span>
                  <h4 className="text-lg font-extrabold text-white">
                    Chronicle of the Week — {skin.name}
                  </h4>
                </div>
                <ThemeBadge tone="accent">Chapter {replaySlide + 1} / 5</ThemeBadge>
              </div>

              {replay ? (
                <>
                  {(() => {
                    const slides = [
                      {
                        title: 'Peak Focus Window',
                        value: replay.peakFocusHour,
                        sub: `${replay.totalFocusMinutes} total focus minutes logged`,
                      },
                      {
                        title: 'Top Subject / Focus Area',
                        value: replay.topSubjectOrTask,
                        sub: 'Highest time investment recorded',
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
                        sub: `Lv.${replay.hunterLevel} • Crest: [${hunter.equippedTitle}]`,
                      },
                    ];
                    const current = slides[replaySlide] || slides[0];
                    return (
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={replaySlide}
                          initial={motionProfile.chronicleSlide.initial}
                          animate={motionProfile.chronicleSlide.animate}
                          exit={motionProfile.chronicleSlide.exit}
                          transition={motionProfile.chronicleSlide.transition}
                          className="rounded-2xl border p-8 text-center space-y-2.5"
                          style={{
                            borderColor: world.palette.borderActive,
                            background: `linear-gradient(135deg, ${world.palette.primaryAccent}1C 0%, rgba(5,8,20,0.85) 100%)`,
                          }}
                        >
                          <div
                            className="font-mono text-xs font-bold uppercase tracking-widest"
                            style={{ color: world.palette.primaryAccent }}
                          >
                            {current.title}
                          </div>
                          <div className="text-2xl sm:text-3xl font-extrabold text-white tabular-nums">
                            {current.value}
                          </div>
                          <div className="text-xs text-slate-300">{current.sub}</div>
                        </motion.div>
                      </AnimatePresence>
                    );
                  })()}

                  {/* Timeline Chapter Dots & Navigation */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <ThemeButton
                      size="sm"
                      variant="secondary"
                      disabled={replaySlide === 0}
                      onClick={() => setReplaySlide((s) => Math.max(0, s - 1))}
                    >
                      Previous Chapter
                    </ThemeButton>
                    <div className="flex items-center gap-2" role="tablist" aria-label="Chronicle Chapters">
                      {[0, 1, 2, 3, 4].map((idx) => (
                        <button
                          key={idx}
                          type="button"
                          aria-label={`Go to chapter ${idx + 1}`}
                          aria-selected={replaySlide === idx}
                          onClick={() => setReplaySlide(idx)}
                          className="cursor-pointer h-2.5 rounded-full transition-all"
                          style={{
                            width: replaySlide === idx ? '24px' : '10px',
                            backgroundColor:
                              replaySlide === idx
                                ? world.palette.primaryAccent
                                : 'rgba(255,255,255,0.2)',
                          }}
                        />
                      ))}
                    </div>
                    <ThemeButton
                      size="sm"
                      variant="primary"
                      disabled={replaySlide === 4}
                      onClick={() => setReplaySlide((s) => Math.min(4, s + 1))}
                    >
                      Next Chapter
                    </ThemeButton>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-400">Loading deterministic weekly chronicle...</p>
              )}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </motion.div>
  );
};
