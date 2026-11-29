import React, { useCallback, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Crown,
  Gamepad2,
  Gift,
  ShoppingBag,
  Sparkles,
  Swords,
  Ticket,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { FocusSession, Task } from '../../types/index.ts';
import type { StudyTopic } from '../../types/study.ts';
import {
  ARCADE_GAMES,
  ARCADE_SHOP_ITEMS,
  ARCADE_THEMES,
  computeArcadeTokenBalance,
  computeWeeklyBossState,
  getDailyArcadeChallenge,
  getLocalDateKey,
  loadGamingZoneStore,
  playArcadeSfx,
  saveGamingZoneStore,
  type ArcadeDifficulty,
  type ArcadeGameId,
  type ArcadeShopItem,
  type GamingZoneStore,
} from '../../lib/gamingZoneEngine.ts';
import { ArcadeGameStage } from './ArcadeGames.tsx';
import { triggerMicroConfetti } from '../../lib/microConfetti.ts';

interface GamingZoneViewProps {
  userId: string;
  tasks: Task[];
  focusSessions: FocusSession[];
  topics: StudyTopic[];
  dailyTargetPct?: number;
  onNotify?: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

type ZoneSubTab = 'arcade' | 'boss' | 'shop';

export const GamingZoneView: React.FC<GamingZoneViewProps> = ({
  userId,
  tasks,
  focusSessions,
  topics,
  dailyTargetPct = 0,
  onNotify,
}) => {
  const [store, setStore] = useState<GamingZoneStore>(() => loadGamingZoneStore(userId));
  const [zoneTab, setZoneTab] = useState<ZoneSubTab>('arcade');
  const [activeGame, setActiveGame] = useState<ArcadeGameId | null>(null);
  const [difficulty, setDifficulty] = useState<ArcadeDifficulty>('normal');
  const [liveScore, setLiveScore] = useState(0);
  const [lastRewardBanner, setLastRewardBanner] = useState<string | null>(null);

  const persistStore = useCallback(
    (updater: (prev: GamingZoneStore) => GamingZoneStore) => {
      setStore((prev) => {
        const next = updater(prev);
        saveGamingZoneStore(userId, next);
        return next;
      });
    },
    [userId]
  );

  const tokenBalance = useMemo(
    () => computeArcadeTokenBalance({ tasks, focusSessions, topics, store }),
    [tasks, focusSessions, topics, store]
  );

  const todayKey = getLocalDateKey();
  const dailyChallenge = useMemo(() => getDailyArcadeChallenge(todayKey), [todayKey]);
  const dailyChallengeClaimed = store.claimedChallengeDates.includes(todayKey);
  const dailyChallengeCompleted =
    (store.highScores[dailyChallenge.gameId] || 0) >= dailyChallenge.targetScore;

  const boss = useMemo(
    () => computeWeeklyBossState({ tasks, focusSessions, topics, store }),
    [tasks, focusSessions, topics, store]
  );

  const freePlayUnlocked = dailyTargetPct >= 100;
  const activeTheme = ARCADE_THEMES[store.activeTheme] || ARCADE_THEMES.cyber_neon;

  const handleLaunchGame = (gameId: ArcadeGameId) => {
    if (!freePlayUnlocked && tokenBalance.available <= 0) {
      playArcadeSfx('gameover', store.sfxMuted);
      onNotify?.(
        'Out of Arcade Tokens! Complete a Task (+1 🪙), Focus Session (+2 🪙), or grab a Token Pack in the Shop.',
        'info'
      );
      return;
    }
    playArcadeSfx('click', store.sfxMuted);
    if (!freePlayUnlocked) {
      persistStore((prev) => ({ ...prev, tokensSpent: prev.tokensSpent + 1 }));
    }
    setLiveScore(0);
    setLastRewardBanner(null);
    setActiveGame(gameId);
  };

  const handleScoreChange = useCallback(
    (score: number) => {
      setLiveScore(score);
      if (!activeGame) return;
      persistStore((prev) => {
        const prevBest = prev.highScores[activeGame] || 0;
        if (score <= prevBest) return prev;
        return {
          ...prev,
          highScores: { ...prev.highScores, [activeGame]: score },
        };
      });
    },
    [activeGame, persistStore]
  );

  const handleGameEnd = useCallback(
    (finalScore: number) => {
      if (!activeGame) return;
      const ticketsEarned = Math.max(5, Math.min(45, Math.floor(finalScore / 8)));
      persistStore((prev) => {
        const prevBest = prev.highScores[activeGame] || 0;
        return {
          ...prev,
          gamesPlayed: prev.gamesPlayed + 1,
          ticketsBalance: prev.ticketsBalance + ticketsEarned,
          ticketsEarnedThisWeek: prev.ticketsEarnedThisWeek + ticketsEarned,
          highScores: {
            ...prev.highScores,
            [activeGame]: Math.max(prevBest, finalScore),
          },
        };
      });
      setLastRewardBanner(`+${ticketsEarned} 🎟️ Tickets earned (+${Math.round(ticketsEarned * 0.5)} Boss Strike DMG!)`);
    },
    [activeGame, persistStore]
  );

  const handleClaimDailyChallenge = () => {
    if (dailyChallengeClaimed || !dailyChallengeCompleted) return;
    playArcadeSfx('victory', store.sfxMuted);
    triggerMicroConfetti({ particleCount: 40 });
    persistStore((prev) => ({
      ...prev,
      ticketsBalance: prev.ticketsBalance + dailyChallenge.rewardTickets,
      ticketsEarnedThisWeek: prev.ticketsEarnedThisWeek + dailyChallenge.rewardTickets,
      bonusTokens: prev.bonusTokens + dailyChallenge.rewardTokens,
      claimedChallengeDates: [...prev.claimedChallengeDates, todayKey],
    }));
    onNotify?.(
      `Daily Challenge Claimed! +${dailyChallenge.rewardTickets} 🎟️ & +${dailyChallenge.rewardTokens} 🪙`,
      'success'
    );
  };

  const handleClaimBossReward = () => {
    if (!boss.defeated || boss.claimed) return;
    playArcadeSfx('victory', store.sfxMuted);
    triggerMicroConfetti({ particleCount: 54 });
    persistStore((prev) => ({
      ...prev,
      ticketsBalance: prev.ticketsBalance + boss.rewardTickets,
      ticketsEarnedThisWeek: prev.ticketsEarnedThisWeek + boss.rewardTickets,
      bonusTokens: prev.bonusTokens + boss.rewardTokens,
      bossesDefeated: prev.bossesDefeated + 1,
      claimedBossWeeks: [...prev.claimedBossWeeks, boss.weekKey],
    }));
    onNotify?.(
      `🏆 ${boss.name} Defeated! Claimed +${boss.rewardTickets} 🎟️ & +${boss.rewardTokens} 🪙`,
      'success'
    );
  };

  const handleBuyOrEquipShopItem = (item: ArcadeShopItem) => {
    const isOwned = item.kind !== 'consumable' && store.ownedShopIds.includes(item.id);

    if (isOwned) {
      playArcadeSfx('click', store.sfxMuted);
      if (item.kind === 'theme' && item.themeId) {
        persistStore((prev) => ({ ...prev, activeTheme: item.themeId! }));
        onNotify?.(`Equipped ${item.title}`, 'success');
      } else if (item.kind === 'title' && item.titleText) {
        persistStore((prev) => ({ ...prev, activeTitle: item.titleText! }));
        onNotify?.(`Equipped title: ${item.titleText}`, 'success');
      }
      return;
    }

    if (store.ticketsBalance < item.costTickets) {
      playArcadeSfx('gameover', store.sfxMuted);
      onNotify?.(`Need ${item.costTickets - store.ticketsBalance} more 🎟️ Tickets!`, 'info');
      return;
    }

    playArcadeSfx('buy', store.sfxMuted);
    persistStore((prev) => {
      const next: GamingZoneStore = {
        ...prev,
        ticketsBalance: prev.ticketsBalance - item.costTickets,
      };
      if (item.kind === 'theme' && item.themeId) {
        next.ownedShopIds = [...prev.ownedShopIds, item.id];
        next.activeTheme = item.themeId;
      } else if (item.kind === 'title' && item.titleText) {
        next.ownedShopIds = [...prev.ownedShopIds, item.id];
        next.activeTitle = item.titleText;
      } else if (item.consumableReward === 'tokens_3') {
        next.bonusTokens = prev.bonusTokens + 3;
      } else if (item.consumableReward === 'freeze_1') {
        next.bonusFreezeShields = prev.bonusFreezeShields + 1;
      }
      return next;
    });
    onNotify?.(`Unlocked ${item.title}!`, 'success');
  };

  const activeGameMeta = activeGame ? ARCADE_GAMES.find((g) => g.id === activeGame) : null;
  const bossHpPct = Math.max(0, Math.min(100, Math.round((boss.currentHp / boss.maxHp) * 100)));

  return (
    <div className="space-y-4">
      {/* Top Gaming Zone HUD */}
      <div
        className={`rounded-2xl p-4 bg-[#0b1026] text-slate-100 border ${activeTheme.borderClass} ${activeTheme.glowClass}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-purple-500/20 border border-purple-400/40 flex items-center justify-center">
              <Gamepad2 className="w-6 h-6 text-purple-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold text-white">FocusFlow Gaming Zone</h2>
                <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                  {store.activeTitle}
                </span>
              </div>
              <p className="text-xs text-slate-300">
                Study to earn 🪙 Tokens · Play 7 zero-AI games for 🎟️ Tickets · Defeat the Weekly Boss
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="px-3 py-1.5 rounded-xl bg-white/[0.06] border border-amber-400/30 flex items-center gap-1.5 font-bold text-amber-300">
              <Coins className="w-3.5 h-3.5" />
              <span>{freePlayUnlocked ? 'FREE PLAY' : `${tokenBalance.available} Tokens`}</span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-white/[0.06] border border-pink-400/30 flex items-center gap-1.5 font-bold text-pink-300">
              <Ticket className="w-3.5 h-3.5" />
              <span>{store.ticketsBalance} Tickets</span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-white/[0.06] border border-emerald-400/30 flex items-center gap-1.5 font-bold text-emerald-300">
              <Trophy className="w-3.5 h-3.5" />
              <span>{store.bossesDefeated} Bosses</span>
            </div>
            <button
              type="button"
              onClick={() => persistStore((prev) => ({ ...prev, sfxMuted: !prev.sfxMuted }))}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200"
              title={store.sfxMuted ? 'Unmute 8-bit SFX' : 'Mute 8-bit SFX'}
            >
              {store.sfxMuted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-emerald-300" />}
            </button>
          </div>
        </div>

        {/* Daily Arcade Challenge Strip */}
        <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="font-semibold text-amber-200">Daily Challenge:</span>
            <span className="text-white">{dailyChallenge.title}</span>
            <span className="text-slate-400">
              (Best: {store.highScores[dailyChallenge.gameId] || 0}/{dailyChallenge.targetScore})
            </span>
          </div>
          {dailyChallengeClaimed ? (
            <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" /> Claimed Today
            </span>
          ) : dailyChallengeCompleted ? (
            <button
              type="button"
              onClick={handleClaimDailyChallenge}
              className="px-3 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold"
            >
              Claim +{dailyChallenge.rewardTickets} 🎟️ +{dailyChallenge.rewardTokens} 🪙
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setZoneTab('arcade');
                handleLaunchGame(dailyChallenge.gameId);
              }}
              className="px-3 py-1 rounded-lg bg-indigo-500/35 hover:bg-indigo-500/50 border border-indigo-400/40 text-indigo-100 font-semibold"
            >
              Play Challenge →
            </button>
          )}
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'arcade', label: 'Arcade Cabinet (7 Games)', icon: Gamepad2 },
            { id: 'boss', label: `Weekly Boss (${bossHpPct}% HP)`, icon: Swords },
            { id: 'shop', label: `Ticket Shop (${store.ticketsBalance} 🎟️)`, icon: ShoppingBag },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = zoneTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                playArcadeSfx('click', store.sfxMuted);
                setZoneTab(t.id);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition ${
                active
                  ? 'bg-[var(--ff-accent)] text-white border-[var(--ff-accent)]'
                  : 'bg-[var(--ff-surface-card)] text-[var(--ff-text-muted)] border-[var(--ff-border-color)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ARCADE CABINET */}
      {zoneTab === 'arcade' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: 7-Game Catalog */}
          <div className="lg:col-span-5 space-y-2.5">
            {ARCADE_GAMES.map((g) => {
              const selected = activeGame === g.id;
              const best = store.highScores[g.id] || 0;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => handleLaunchGame(g.id)}
                  className={`w-full text-left p-3 rounded-2xl border transition flex items-center justify-between gap-3 ${
                    selected
                      ? 'bg-indigo-500/15 border-indigo-400/60 shadow-sm'
                      : 'bg-[var(--ff-surface-card)] border-[var(--ff-border-color)] hover:border-indigo-400/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-2xl shrink-0">{g.emoji}</span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-[var(--ff-text-primary)]">{g.title}</span>
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)]">
                          {g.category}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--ff-text-muted)] truncate">{g.tagline}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[10px] text-[var(--ff-text-muted)]">Best</div>
                    <div className="text-xs font-mono font-bold text-amber-400">
                      {best} {g.scoreUnit}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Active Playable Stage */}
          <div className="lg:col-span-7">
            <div
              className={`rounded-2xl p-5 bg-[#090d24] text-slate-100 border ${activeTheme.borderClass} ${activeTheme.glowClass} min-h-[420px] flex flex-col justify-between`}
            >
              {activeGame && activeGameMeta ? (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
                    <div>
                      <div className="text-sm font-extrabold text-white flex items-center gap-2">
                        <span>{activeGameMeta.emoji}</span>
                        <span>{activeGameMeta.title}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">{activeGameMeta.controlsHint}</div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10 text-[10px]">
                        {(['chill', 'normal', 'turbo'] as const).map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => {
                              playArcadeSfx('click', store.sfxMuted);
                              setDifficulty(d);
                            }}
                            className={`px-2 py-1 rounded-md font-bold capitalize ${
                              difficulty === d ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-white'
                            }`}
                          >
                            {d}
                          </button>
                        ))}
                      </div>
                      <div className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/30 font-mono text-xs font-bold text-amber-300">
                        {liveScore} {activeGameMeta.scoreUnit}
                      </div>
                    </div>
                  </div>

                  <div className="py-4 flex flex-col items-center justify-center flex-1">
                    <ArcadeGameStage
                      gameId={activeGame}
                      difficulty={difficulty}
                      themeId={store.activeTheme}
                      sfxMuted={store.sfxMuted}
                      highScore={store.highScores[activeGame] || 0}
                      onScoreChange={handleScoreChange}
                      onGameEnd={handleGameEnd}
                    />
                  </div>

                  {lastRewardBanner && (
                    <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-semibold text-emerald-200 text-center">
                      🎉 {lastRewardBanner}
                    </div>
                  )}
                </>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center text-center space-y-3 py-10">
                  <div className="text-4xl">🕹️</div>
                  <h3 className="text-base font-extrabold text-white">Select a Game to Launch</h3>
                  <p className="text-xs text-slate-400 max-w-sm">
                    Pick any of the 7 retro & brain-boost mini-games on the left. Each session costs{' '}
                    <strong className="text-amber-300">1 🪙 Token</strong> (or FREE when you hit 100% daily focus goal).
                  </p>
                  <button
                    type="button"
                    onClick={() => handleLaunchGame('snake')}
                    className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold"
                  >
                    Quick Start: 🐍 Neon Snake
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: WEEKLY FOCUS BOSS BATTLE */}
      {zoneTab === 'boss' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-2xl p-5 bg-[#0b1026] text-slate-100 border border-rose-500/35 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-2xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-3xl">
                  {boss.emoji}
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-300">
                    Weekly Focus Boss · {boss.weekKey}
                  </div>
                  <h3 className="text-lg font-extrabold text-white">{boss.name}</h3>
                  <p className="text-xs text-slate-400">{boss.title}</p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  boss.defeated
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    : 'bg-rose-500/20 text-rose-200 border border-rose-400/40'
                }`}
              >
                {boss.defeated ? 'DEFEATED' : `${boss.currentHp} / ${boss.maxHp} HP`}
              </span>
            </div>

            {/* HP Bar */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-slate-300">Boss HP Remaining</span>
                <span className="text-rose-300 font-bold">{bossHpPct}%</span>
              </div>
              <div className="h-4 rounded-full bg-slate-900 border border-white/10 overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    boss.defeated ? 'bg-emerald-400' : 'bg-gradient-to-r from-rose-600 via-orange-500 to-amber-400'
                  }`}
                  style={{ width: `${bossHpPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400">
                Total Damage Dealt This Week: <strong className="text-white">{boss.damageDealt} DMG</strong>
              </p>
            </div>

            {boss.defeated ? (
              boss.claimed ? (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-semibold text-emerald-200 flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-300" />
                  Victory Chest claimed! A new Boss spawns next Monday.
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleClaimBossReward}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-emerald-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 shadow-lg"
                >
                  <Gift className="w-4 h-4" />
                  Claim Boss Victory Chest (+{boss.rewardTickets} 🎟️ & +{boss.rewardTokens} 🪙)
                </button>
              )
            ) : (
              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 text-xs text-slate-300">
                Complete Pomodoro sessions (<strong className="text-white">3 DMG/min</strong>), Tasks (
                <strong className="text-white">45 DMG</strong>), Study Topics (
                <strong className="text-white">60 DMG</strong>), or earn Arcade Tickets to strike the boss!
              </div>
            )}
          </div>

          {/* Damage Breakdown */}
          <div className="lg:col-span-5 rounded-2xl p-4 bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] space-y-3">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">This Week&apos;s Attack Log</h4>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--ff-surface-muted)]">
                <span>⏱️ Focus Sessions ({boss.breakdown.focusMinutes} min)</span>
                <span className="font-mono font-bold text-indigo-400">-{boss.breakdown.focusDmg} HP</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--ff-surface-muted)]">
                <span>✅ Tasks Completed ({boss.breakdown.tasksDone})</span>
                <span className="font-mono font-bold text-emerald-400">-{boss.breakdown.taskDmg} HP</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--ff-surface-muted)]">
                <span>📚 Topics Mastered ({boss.breakdown.topicsMastered})</span>
                <span className="font-mono font-bold text-amber-400">-{boss.breakdown.topicDmg} HP</span>
              </div>
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--ff-surface-muted)]">
                <span>🕹️ Arcade Strike Bonus</span>
                <span className="font-mono font-bold text-pink-400">-{boss.breakdown.arcadeBonusDmg} HP</span>
              </div>
            </div>
            <div className="pt-2 border-t border-[var(--ff-border-color)] flex items-center justify-between text-xs text-[var(--ff-text-muted)]">
              <span>Games Played: {store.gamesPlayed}</span>
              <span>Streak Shields Banked: ❄️ {store.bonusFreezeShields}</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: TICKET REWARD SHOP */}
      {zoneTab === 'shop' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {ARCADE_SHOP_ITEMS.map((item) => {
            const owned = item.kind !== 'consumable' && store.ownedShopIds.includes(item.id);
            const equipped =
              (item.kind === 'theme' && store.activeTheme === item.themeId) ||
              (item.kind === 'title' && store.activeTitle === item.titleText);
            return (
              <div
                key={item.id}
                className="p-4 rounded-2xl bg-[var(--ff-surface-card)] border border-[var(--ff-border-color)] flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-2xl">{item.emoji}</span>
                    <span className="px-2 py-0.5 rounded-full bg-pink-500/15 text-pink-400 text-[11px] font-bold">
                      {item.costTickets} 🎟️
                    </span>
                  </div>
                  <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{item.title}</h4>
                  <p className="text-xs text-[var(--ff-text-muted)]">{item.description}</p>
                </div>

                <button
                  type="button"
                  onClick={() => handleBuyOrEquipShopItem(item)}
                  className={`w-full py-2 rounded-xl text-xs font-bold transition ${
                    equipped
                      ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-400/40'
                      : owned
                        ? 'bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-400/40'
                        : store.ticketsBalance >= item.costTickets
                          ? 'bg-[var(--ff-accent)] hover:opacity-90 text-white'
                          : 'bg-[var(--ff-surface-muted)] text-[var(--ff-text-muted)] cursor-not-allowed'
                  }`}
                >
                  {equipped
                    ? '✓ Equipped'
                    : owned
                      ? 'Equip'
                      : `Redeem (${item.costTickets} 🎟️)`}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default GamingZoneView;
