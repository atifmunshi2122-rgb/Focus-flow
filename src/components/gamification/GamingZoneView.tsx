import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Coins,
  Crown,
  Flame,
  Gamepad2,
  Gift,
  Play,
  Shield,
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
  computeArcadeTokenBalance,
  computeWeeklyBossState,
  getDailyArcadeChallenge,
  getLocalDateKey,
  loadGamingZoneStore,
  playArcadeSfx,
  saveGamingZoneStore,
  type ArcadeDifficulty,
  type ArcadeGameId,
  type ArcadeGameMeta,
  type ArcadeShopItem,
  type GamingZoneStore,
  type ShopItemRarity,
} from '../../lib/gamingZoneEngine.ts';
import { ArcadeGameStage } from './ArcadeGames.tsx';
import { triggerMicroConfetti } from '../../lib/microConfetti.ts';
import { useMotionPreferences } from '../ui/MotionPrimitives.tsx';
import { VIRUS_UI } from './virusTheme.ts';

interface GamingZoneViewProps {
  userId: string;
  tasks: Task[];
  focusSessions: FocusSession[];
  topics: StudyTopic[];
  dailyTargetPct?: number;
  onNotify?: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

type ZoneSubTab = 'arcade' | 'boss' | 'shop';
type GameCategoryFilter = 'All' | ArcadeGameMeta['category'];

const SHOP_RARITY_STYLES: Record<ShopItemRarity, { label: string; badgeClass: string }> = {
  common: {
    label: 'Common',
    badgeClass: 'bg-[#182238] text-[#929CB1] border-[#24324F]',
  },
  rare: {
    label: 'Rare',
    badgeClass: 'bg-[var(--virus-accent,#9878FF)]/15 text-[var(--virus-accent-soft,#B8A0FF)] border-[var(--virus-accent,#9878FF)]/30',
  },
  epic: {
    label: 'Epic',
    badgeClass: 'bg-[var(--virus-accent,#9878FF)]/20 text-[#F4F5FA] border-[var(--virus-accent-soft,#B8A0FF)]/40',
  },
  legendary: {
    label: 'Legendary',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/35',
  },
};

function GameCoverArtwork({ gameId }: { gameId: ArcadeGameId }) {
  switch (gameId) {
    case 'snake':
      return (
        <svg viewBox="0 0 64 44" className="w-12 h-9 shrink-0" aria-hidden="true">
          <rect width="64" height="44" rx="10" fill="#182238" />
          <path
            d="M12 30h16v-8h12v-8h8"
            fill="none"
            stroke="#10b981"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="52" cy="14" r="3" fill="#B8A0FF" />
          <circle cx="20" cy="14" r="2.8" fill="#F59E0B" />
        </svg>
      );
    case 'breakout':
      return (
        <svg viewBox="0 0 64 44" className="w-12 h-9 shrink-0" aria-hidden="true">
          <rect width="64" height="44" rx="10" fill="#182238" />
          <rect x="8" y="8" width="14" height="5" rx="2" fill="#9878FF" />
          <rect x="25" y="8" width="14" height="5" rx="2" fill="#B8A0FF" />
          <rect x="42" y="8" width="14" height="5" rx="2" fill="#9878FF" />
          <rect x="8" y="16" width="14" height="5" rx="2" fill="#10b981" />
          <rect x="42" y="16" width="14" height="5" rx="2" fill="#F59E0B" />
          <circle cx="32" cy="25" r="2.8" fill="#F4F5FA" />
          <rect x="20" y="34" width="24" height="4" rx="2" fill="#B8A0FF" />
        </svg>
      );
    case 'pong':
      return (
        <svg viewBox="0 0 64 44" className="w-12 h-9 shrink-0" aria-hidden="true">
          <rect width="64" height="44" rx="10" fill="#182238" />
          <line x1="32" y1="6" x2="32" y2="38" stroke="#24324F" strokeWidth="1.5" strokeDasharray="3 3" />
          <rect x="9" y="11" width="4" height="16" rx="2" fill="#9878FF" />
          <rect x="51" y="17" width="4" height="16" rx="2" fill="#10b981" />
          <circle cx="35" cy="19" r="3" fill="#F59E0B" />
        </svg>
      );
    case '2048':
      return (
        <svg viewBox="0 0 64 44" className="w-12 h-9 shrink-0" aria-hidden="true">
          <rect width="64" height="44" rx="10" fill="#182238" />
          <rect x="11" y="7" width="18" height="13" rx="3" fill="#24324F" />
          <rect x="34" y="7" width="18" height="13" rx="3" fill="#9878FF" />
          <rect x="11" y="23" width="18" height="13" rx="3" fill="#1E2942" />
          <rect x="34" y="23" width="18" height="13" rx="3" fill="#F59E0B" />
          <text x="43" y="32" textAnchor="middle" fontSize="7" fontWeight="700" fill="#0B1020">
            2048
          </text>
        </svg>
      );
    case 'memory':
      return (
        <svg viewBox="0 0 64 44" className="w-12 h-9 shrink-0" aria-hidden="true">
          <rect width="64" height="44" rx="10" fill="#182238" />
          {[0, 1, 2].map((r) =>
            [0, 1, 2].map((c) => {
              const lit = (r === 0 && c === 1) || (r === 1 && c === 0) || (r === 2 && c === 2);
              return (
                <rect
                  key={`${r}-${c}`}
                  x={15 + c * 12}
                  y={6 + r * 11}
                  width="9"
                  height="8"
                  rx="2"
                  fill={lit ? '#9878FF' : '#24324F'}
                />
              );
            })
          )}
        </svg>
      );
    case 'typing':
      return (
        <svg viewBox="0 0 64 44" className="w-12 h-9 shrink-0" aria-hidden="true">
          <rect width="64" height="44" rx="10" fill="#182238" />
          <rect x="9" y="10" width="46" height="24" rx="5" fill="#121A2B" stroke="#24324F" strokeWidth="1" />
          <path d="M16 20l5 4-5 4" fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <line x1="26" y1="28" x2="40" y2="28" stroke="#B8A0FF" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );
    case 'mathblitz':
      return (
        <svg viewBox="0 0 64 44" className="w-12 h-9 shrink-0" aria-hidden="true">
          <rect width="64" height="44" rx="10" fill="#182238" />
          <path d="M35 7L21 24h10l-3 13 15-18H33l2-12z" fill="#F59E0B" />
        </svg>
      );
  }
}

export const GamingZoneView: React.FC<GamingZoneViewProps> = ({
  userId,
  tasks,
  focusSessions,
  topics,
  dailyTargetPct = 0,
  onNotify,
}) => {
  const { isDisabled } = useMotionPreferences();
  const [store, setStore] = useState<GamingZoneStore>(() => loadGamingZoneStore(userId));
  const [zoneTab, setZoneTab] = useState<ZoneSubTab>('arcade');
  const [categoryFilter, setCategoryFilter] = useState<GameCategoryFilter>('All');
  const [activeGame, setActiveGame] = useState<ArcadeGameId | null>(null);
  const [difficulty, setDifficulty] = useState<ArcadeDifficulty>('normal');
  const [liveScore, setLiveScore] = useState(0);
  const [lastRewardBanner, setLastRewardBanner] = useState<string | null>(null);

  useEffect(() => {
    setStore(loadGamingZoneStore(userId));
    setActiveGame(null);
    setLiveScore(0);
    setLastRewardBanner(null);
  }, [userId]);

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
  const dailyChallengeBest = store.dailyHighScores?.[todayKey]?.[dailyChallenge.gameId] || 0;
  const dailyChallengeCompleted = dailyChallengeBest >= dailyChallenge.targetScore;
  const dailyChallengePct = Math.min(
    100,
    Math.round((dailyChallengeBest / Math.max(1, dailyChallenge.targetScore)) * 100)
  );

  const boss = useMemo(
    () => computeWeeklyBossState({ tasks, focusSessions, topics, store }),
    [tasks, focusSessions, topics, store]
  );

  const filteredGames = useMemo(
    () =>
      categoryFilter === 'All'
        ? ARCADE_GAMES
        : ARCADE_GAMES.filter((g) => g.category === categoryFilter),
    [categoryFilter]
  );

  const personalBestSummary = useMemo(() => {
    const entries = Object.entries(store.highScores).filter(([, score]) => (score || 0) > 0);
    return { gamesWithRecords: entries.length };
  }, [store.highScores]);

  const freePlayUnlocked = dailyTargetPct >= 100;

  const handleLaunchGame = (gameId: ArcadeGameId) => {
    if (!freePlayUnlocked && tokenBalance.available <= 0) {
      playArcadeSfx('gameover', store.sfxMuted);
      onNotify?.(
        'Out of Gaming Tokens. Complete a Task (+1), Focus Session (+2), or redeem a Token Pack in the Shop.',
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
        const prevDailyMap = prev.dailyHighScores?.[todayKey] || {};
        const prevDailyBest = prevDailyMap[activeGame] || 0;
        if (score <= prevBest && score <= prevDailyBest) return prev;
        return {
          ...prev,
          highScores:
            score > prevBest ? { ...prev.highScores, [activeGame]: score } : prev.highScores,
          dailyHighScores:
            score > prevDailyBest
              ? {
                  ...(prev.dailyHighScores || {}),
                  [todayKey]: { ...prevDailyMap, [activeGame]: score },
                }
              : prev.dailyHighScores,
        };
      });
    },
    [activeGame, persistStore, todayKey]
  );

  const handleGameEnd = useCallback(
    (finalScore: number) => {
      if (!activeGame) return;
      const ticketsEarned = Math.max(5, Math.min(45, Math.floor(finalScore / 8)));
      persistStore((prev) => {
        const prevBest = prev.highScores[activeGame] || 0;
        const prevDailyMap = prev.dailyHighScores?.[todayKey] || {};
        const prevDailyBest = prevDailyMap[activeGame] || 0;
        return {
          ...prev,
          gamesPlayed: prev.gamesPlayed + 1,
          ticketsBalance: prev.ticketsBalance + ticketsEarned,
          ticketsEarnedThisWeek: prev.ticketsEarnedThisWeek + ticketsEarned,
          highScores: {
            ...prev.highScores,
            [activeGame]: Math.max(prevBest, finalScore),
          },
          dailyHighScores: {
            ...(prev.dailyHighScores || {}),
            [todayKey]: {
              ...prevDailyMap,
              [activeGame]: Math.max(prevDailyBest, finalScore),
            },
          },
        };
      });
      setLastRewardBanner(
        `+${ticketsEarned} Tickets earned (+${Math.round(ticketsEarned * 0.5)} Boss Strike DMG)`
      );
    },
    [activeGame, persistStore, todayKey]
  );

  const handleClaimDailyChallenge = () => {
    if (dailyChallengeClaimed || !dailyChallengeCompleted) return;
    playArcadeSfx('victory', store.sfxMuted);
    if (!isDisabled) triggerMicroConfetti({ particleCount: 30 });
    persistStore((prev) => {
      if (prev.claimedChallengeDates.includes(todayKey)) return prev;
      return {
        ...prev,
        ticketsBalance: prev.ticketsBalance + dailyChallenge.rewardTickets,
        ticketsEarnedThisWeek: prev.ticketsEarnedThisWeek + dailyChallenge.rewardTickets,
        bonusTokens: prev.bonusTokens + dailyChallenge.rewardTokens,
        claimedChallengeDates: [...prev.claimedChallengeDates, todayKey],
      };
    });
    onNotify?.(
      `Daily Challenge Claimed: +${dailyChallenge.rewardTickets} Tickets & +${dailyChallenge.rewardTokens} Tokens`,
      'success'
    );
  };

  const handleClaimBossReward = () => {
    if (!boss.defeated || boss.claimed) return;
    playArcadeSfx('victory', store.sfxMuted);
    if (!isDisabled) triggerMicroConfetti({ particleCount: 40 });
    persistStore((prev) => {
      if (prev.claimedBossWeeks.includes(boss.weekKey)) return prev;
      return {
        ...prev,
        ticketsBalance: prev.ticketsBalance + boss.rewardTickets,
        ticketsEarnedThisWeek: prev.ticketsEarnedThisWeek + boss.rewardTickets,
        bonusTokens: prev.bonusTokens + boss.rewardTokens,
        bossesDefeated: prev.bossesDefeated + 1,
        claimedBossWeeks: [...prev.claimedBossWeeks, boss.weekKey],
      };
    });
    onNotify?.(
      `${boss.name} Defeated: +${boss.rewardTickets} Tickets & +${boss.rewardTokens} Tokens`,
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
      onNotify?.(`Need ${item.costTickets - store.ticketsBalance} more Tickets`, 'info');
      return;
    }

    playArcadeSfx('buy', store.sfxMuted);
    persistStore((prev) => {
      if (prev.ticketsBalance < item.costTickets) return prev;
      const next: GamingZoneStore = {
        ...prev,
        ticketsBalance: prev.ticketsBalance - item.costTickets,
      };
      if (item.kind === 'theme' && item.themeId) {
        next.ownedShopIds = Array.from(new Set([...prev.ownedShopIds, item.id]));
        next.activeTheme = item.themeId;
      } else if (item.kind === 'title' && item.titleText) {
        next.ownedShopIds = Array.from(new Set([...prev.ownedShopIds, item.id]));
        next.activeTitle = item.titleText;
      } else if (item.consumableReward === 'tokens_3') {
        next.bonusTokens = prev.bonusTokens + 3;
      } else if (item.consumableReward === 'freeze_1') {
        next.bonusFreezeShields = prev.bonusFreezeShields + 1;
      }
      return next;
    });
    onNotify?.(`Unlocked ${item.title}`, 'success');
  };

  const activeGameMeta = activeGame ? ARCADE_GAMES.find((g) => g.id === activeGame) : null;
  const bossHpPct = Math.max(0, Math.min(100, Math.round((boss.currentHp / boss.maxHp) * 100)));

  return (
    <div className="space-y-4">
      {/* Gaming Zone Summary Bar */}
      <div className={`${VIRUS_UI.card} p-4 sm:p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#182238] border border-[#24324F] flex items-center justify-center shrink-0">
              <Gamepad2 className="w-5 h-5 text-[#B8A0FF]" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-semibold text-[#F4F5FA]">Gaming Zone</h2>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${VIRUS_UI.accentPill}`}>
                  {store.activeTitle}
                </span>
              </div>
              <p className="text-xs text-[#929CB1]">
                Earn tokens from real study · Play 7 deterministic mini-games for tickets · Strike the Weekly Boss
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className={`${VIRUS_UI.elevated} px-3 py-1.5 flex items-center gap-1.5 font-mono font-semibold text-amber-300`}>
              <Coins className="w-3.5 h-3.5" />
              <span>{freePlayUnlocked ? 'FREE PLAY' : `${tokenBalance.available} Tokens`}</span>
            </div>
            <div className={`${VIRUS_UI.elevated} px-3 py-1.5 flex items-center gap-1.5 font-mono font-semibold text-[#B8A0FF]`}>
              <Ticket className="w-3.5 h-3.5" />
              <span>{store.ticketsBalance} Tickets</span>
            </div>
            <div className={`${VIRUS_UI.elevated} px-3 py-1.5 flex items-center gap-1.5 font-mono font-semibold text-emerald-400`}>
              <Trophy className="w-3.5 h-3.5" />
              <span>{store.bossesDefeated} Bosses</span>
            </div>
            <button
              type="button"
              onClick={() => persistStore((prev) => ({ ...prev, sfxMuted: !prev.sfxMuted }))}
              className={`p-2 rounded-xl ${VIRUS_UI.subtleButton}`}
              title={store.sfxMuted ? 'Unmute 8-bit SFX' : 'Mute 8-bit SFX'}
              aria-label={store.sfxMuted ? 'Unmute game sound effects' : 'Mute game sound effects'}
            >
              {store.sfxMuted ? (
                <VolumeX className="w-4 h-4 text-amber-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              )}
            </button>
          </div>
        </div>

        {/* Daily Challenge Panel */}
        <div className={`${VIRUS_UI.elevated} p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap text-xs">
              <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="font-semibold text-amber-300">Daily Challenge</span>
              <span className="text-[#F4F5FA] font-medium">{dailyChallenge.title}</span>
              <span className="font-mono text-[11px] text-[#929CB1]">
                ({dailyChallengeBest} / {dailyChallenge.targetScore})
              </span>
            </div>
            <div className="h-1.5 max-w-md rounded-full bg-[#121A2B] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  dailyChallengeCompleted ? 'bg-emerald-400' : 'bg-[var(--virus-accent,#9878FF)]'
                }`}
                style={{ width: `${dailyChallengePct}%` }}
              />
            </div>
          </div>

          <div className="shrink-0">
            {dailyChallengeClaimed ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25">
                <CheckCircle2 className="w-3.5 h-3.5" /> Claimed Today
              </span>
            ) : dailyChallengeCompleted ? (
              <button
                type="button"
                onClick={handleClaimDailyChallenge}
                className="cursor-pointer px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#0B1020] font-semibold text-xs transition-colors"
              >
                Claim +{dailyChallenge.rewardTickets} Tickets &amp; +{dailyChallenge.rewardTokens} Tokens
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setZoneTab('arcade');
                  handleLaunchGame(dailyChallenge.gameId);
                }}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs ${VIRUS_UI.accentButton}`}
              >
                <Play className="w-3 h-3" /> Play Challenge
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Zone Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'arcade', label: 'Arcade Games (7)', icon: Gamepad2 },
              { id: 'boss', label: `Boss Battle (${bossHpPct}% HP)`, icon: Swords },
              { id: 'shop', label: `Ticket Shop (${store.ticketsBalance})`, icon: ShoppingBag },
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
                className={`cursor-pointer px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
                  active
                    ? 'bg-[var(--virus-accent,#9878FF)] text-[#0B1020] border-[var(--virus-accent,#9878FF)]'
                    : 'bg-[#121A2B] text-[#929CB1] border-[#1E2942] hover:text-[#F4F5FA]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="text-[11px] text-[#929CB1] font-mono">
          {store.gamesPlayed} sessions · {personalBestSummary.gamesWithRecords}/7 records set
        </div>
      </div>

      {/* TAB 1: ARCADE CABINET */}
      {zoneTab === 'arcade' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Category Filter + Game Cover Cards */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {(['All', 'Classic', 'Puzzle', 'Brain', 'Speed'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-[var(--virus-accent,#9878FF)]/20 text-[var(--virus-accent-soft,#B8A0FF)] border-[var(--virus-accent,#9878FF)]/40'
                      : 'bg-[#121A2B] text-[#929CB1] border-[#1E2942] hover:text-[#F4F5FA]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              {filteredGames.map((g) => {
                const selected = activeGame === g.id;
                const best = store.highScores[g.id] || 0;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => handleLaunchGame(g.id)}
                    className={`cursor-pointer w-full text-left p-3 rounded-2xl border transition-all duration-200 flex items-center justify-between gap-3 ${
                      selected
                        ? 'bg-[#182238] border-[var(--virus-accent,#9878FF)]/60'
                        : 'bg-[#121A2B] border-[#1E2942] hover:bg-[#182238] hover:border-[#2B3A5A]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <GameCoverArtwork gameId={g.id} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-semibold text-[#F4F5FA]">{g.title}</span>
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[#182238] text-[#929CB1] border border-[#24324F]">
                            {g.category}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#929CB1] truncate mt-0.5">{g.tagline}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[10px] text-[#929CB1] uppercase tracking-wider">Best</div>
                      <div className="text-xs font-mono font-bold text-amber-400">
                        {best} {g.scoreUnit}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Active Playable Stage */}
          <div className="lg:col-span-7">
            <div className={`${VIRUS_UI.card} p-5 min-h-[440px] flex flex-col justify-between`}>
              <AnimatePresence mode="wait">
                {activeGame && activeGameMeta ? (
                  <motion.div
                    key={activeGame}
                    initial={isDisabled ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={isDisabled ? { opacity: 0 } : { opacity: 0, y: -6 }}
                    transition={{ duration: isDisabled ? 0 : 0.18 }}
                    className="flex flex-col flex-1 justify-between"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1E2942]">
                      <div className="flex items-center gap-2.5">
                        <GameCoverArtwork gameId={activeGame} />
                        <div>
                          <div className="text-sm font-semibold text-[#F4F5FA]">
                            {activeGameMeta.title}
                          </div>
                          <div className="text-[11px] text-[#929CB1]">
                            {activeGameMeta.controlsHint}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="flex rounded-lg bg-[#182238] p-0.5 border border-[#24324F] text-[10px]">
                          {(['chill', 'normal', 'turbo'] as const).map((d) => (
                            <button
                              key={d}
                              type="button"
                              onClick={() => {
                                playArcadeSfx('click', store.sfxMuted);
                                setDifficulty(d);
                              }}
                              className={`cursor-pointer px-2 py-1 rounded-md font-semibold capitalize transition-colors ${
                                difficulty === d
                                  ? 'bg-[var(--virus-accent,#9878FF)] text-[#0B1020]'
                                  : 'text-[#929CB1] hover:text-[#F4F5FA]'
                              }`}
                            >
                              {d}
                            </button>
                          ))}
                        </div>
                        <div className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-400/30 font-mono text-xs font-bold text-amber-300">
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
                      <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs font-semibold text-emerald-400 text-center">
                        {lastRewardBanner}
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="idle-stage"
                    initial={isDisabled ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="flex-1 flex flex-col items-center justify-center text-center space-y-3 py-10"
                  >
                    <div className="w-12 h-12 rounded-2xl bg-[#182238] border border-[#24324F] flex items-center justify-center text-[#B8A0FF]">
                      <Gamepad2 className="w-6 h-6" />
                    </div>
                    <h3 className="text-base font-semibold text-[#F4F5FA]">Select a Game to Launch</h3>
                    <p className="text-xs text-[#929CB1] max-w-sm">
                      Choose any of the 7 deterministic mini-games on the left. Each session costs{' '}
                      <strong className="text-amber-300">1 Token</strong> (or plays free once you reach 100% of your daily study goal).
                    </p>
                    <button
                      type="button"
                      onClick={() => handleLaunchGame('snake')}
                      className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs ${VIRUS_UI.accentButton}`}
                    >
                      <Play className="w-3.5 h-3.5" /> Quick Start: Neon Snake
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: WEEKLY FOCUS BOSS BATTLE */}
      {zoneTab === 'boss' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className={`lg:col-span-7 ${VIRUS_UI.card} p-5 space-y-4`}>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[#182238] border border-[#24324F] flex items-center justify-center text-amber-400">
                  <Swords className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#B8A0FF]">
                    Weekly Focus Boss · {boss.weekKey}
                  </div>
                  <h3 className="text-lg font-semibold text-[#F4F5FA]">{boss.name}</h3>
                  <p className="text-xs text-[#929CB1]">{boss.title}</p>
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold border ${
                  boss.defeated
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                }`}
              >
                {boss.defeated ? 'DEFEATED' : `${boss.currentHp} / ${boss.maxHp} HP`}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex justify-between text-xs font-mono">
                <span className="text-[#929CB1]">Boss HP Remaining</span>
                <span className="text-[#F4F5FA] font-semibold">{bossHpPct}%</span>
              </div>
              <div className="h-3 rounded-full bg-[#182238] border border-[#24324F] overflow-hidden">
                <motion.div
                  initial={isDisabled ? { width: `${bossHpPct}%` } : { width: '100%' }}
                  animate={{ width: `${bossHpPct}%` }}
                  transition={isDisabled ? { duration: 0 } : { duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                  className={`h-full rounded-full ${
                    boss.defeated ? 'bg-emerald-400' : 'bg-gradient-to-r from-[var(--virus-accent,#9878FF)] to-amber-400'
                  }`}
                />
              </div>
              <p className="text-[11px] text-[#929CB1]">
                Total Damage Dealt This Week:{' '}
                <strong className="text-[#F4F5FA] font-mono">{boss.damageDealt} DMG</strong>
              </p>
            </div>

            {boss.defeated ? (
              boss.claimed ? (
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-semibold text-emerald-400 flex items-center gap-2">
                  <Crown className="w-4 h-4 text-amber-400 shrink-0" />
                  Victory Chest claimed! A new Boss spawns next Monday.
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleClaimBossReward}
                  className={`w-full py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 ${VIRUS_UI.accentButton}`}
                >
                  <Gift className="w-4 h-4" />
                  Claim Boss Victory Chest (+{boss.rewardTickets} Tickets &amp; +{boss.rewardTokens} Tokens)
                </button>
              )
            ) : (
              <div className={`${VIRUS_UI.elevated} p-3 text-xs text-[#929CB1]`}>
                Complete Pomodoro sessions (<strong className="text-[#F4F5FA]">3 DMG/min</strong>), Tasks (
                <strong className="text-[#F4F5FA]">45 DMG</strong>), Study Topics (
                <strong className="text-[#F4F5FA]">60 DMG</strong>), or earn Arcade Tickets to strike the boss.
              </div>
            )}
          </div>

          <div className={`lg:col-span-5 ${VIRUS_UI.card} p-5 space-y-3`}>
            <h4 className="text-sm font-semibold text-[#F4F5FA] flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-400" />
              This Week&apos;s Attack Log
            </h4>
            <div className="space-y-2 text-xs">
              <div className={`flex items-center justify-between p-2.5 ${VIRUS_UI.elevated}`}>
                <span className="text-[#929CB1]">Focus Sessions ({boss.breakdown.focusMinutes} min)</span>
                <span className="font-mono font-bold text-[#B8A0FF]">-{boss.breakdown.focusDmg} HP</span>
              </div>
              <div className={`flex items-center justify-between p-2.5 ${VIRUS_UI.elevated}`}>
                <span className="text-[#929CB1]">Tasks Completed ({boss.breakdown.tasksDone})</span>
                <span className="font-mono font-bold text-emerald-400">-{boss.breakdown.taskDmg} HP</span>
              </div>
              <div className={`flex items-center justify-between p-2.5 ${VIRUS_UI.elevated}`}>
                <span className="text-[#929CB1]">Topics Mastered ({boss.breakdown.topicsMastered})</span>
                <span className="font-mono font-bold text-amber-400">-{boss.breakdown.topicDmg} HP</span>
              </div>
              <div className={`flex items-center justify-between p-2.5 ${VIRUS_UI.elevated}`}>
                <span className="text-[#929CB1]">Arcade Strike Bonus</span>
                <span className="font-mono font-bold text-[#F4F5FA]">-{boss.breakdown.arcadeBonusDmg} HP</span>
              </div>
            </div>
            <div className="pt-2 border-t border-[#1E2942] flex items-center justify-between text-xs text-[#929CB1]">
              <span>Games Played: {store.gamesPlayed}</span>
              <span className="inline-flex items-center gap-1 text-[#B8A0FF]">
                <Shield className="w-3.5 h-3.5" /> {store.bonusFreezeShields} Shields Banked
              </span>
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
            const rarityStyle = SHOP_RARITY_STYLES[item.rarity || 'common'];

            return (
              <div
                key={item.id}
                className={`p-4 ${VIRUS_UI.cardInteractive} flex flex-col justify-between gap-3.5`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-10 h-10 rounded-xl bg-[#182238] border border-[#24324F] flex items-center justify-center shrink-0">
                      {item.kind === 'theme' ? (
                        <span
                          className="w-4 h-4 rounded-full border border-white/30"
                          style={{ backgroundColor: item.previewHex || '#9878FF' }}
                        />
                      ) : item.kind === 'title' ? (
                        <Crown className="w-4 h-4" style={{ color: item.previewHex || '#F59E0B' }} />
                      ) : (
                        <Coins className="w-4 h-4" style={{ color: item.previewHex || '#B8A0FF' }} />
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border ${rarityStyle.badgeClass}`}
                      >
                        {rarityStyle.label}
                      </span>
                      <span className={`px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold ${VIRUS_UI.accentPill}`}>
                        {item.costTickets} Tix
                      </span>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-sm font-semibold text-[#F4F5FA]">{item.title}</h4>
                    <p className="text-xs text-[#929CB1] mt-0.5">{item.description}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => handleBuyOrEquipShopItem(item)}
                  className={`cursor-pointer w-full py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    equipped
                      ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                      : owned
                        ? 'bg-[#182238] hover:bg-[#1F2C47] text-[var(--virus-accent-soft,#B8A0FF)] border-[var(--virus-accent,#9878FF)]/40'
                        : store.ticketsBalance >= item.costTickets
                          ? 'bg-[var(--virus-accent,#9878FF)] hover:opacity-90 text-[#0B1020] border-[var(--virus-accent,#9878FF)]'
                          : 'bg-[#182238] text-[#929CB1]/60 border-[#24324F] cursor-not-allowed'
                  }`}
                >
                  {equipped
                    ? 'Equipped'
                    : owned
                      ? 'Equip Item'
                      : `Redeem (${item.costTickets} Tickets)`}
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
