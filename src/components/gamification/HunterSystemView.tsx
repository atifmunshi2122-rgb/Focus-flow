import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Clock,
  Crown,
  Flame,
  Gift,
  Lock,
  Pause,
  Play,
  Plus,
  Shield,
  Skull,
  Sparkles,
  Swords,
  Users,
  X,
  QrCode,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  abandonRecoveryZone,
  allocateHunterStat,
  buildExecutiveReplaySummary,
  buyHunterShopItem,
  canCreateSRankGate,
  completePenaltyZone,
  createHunterDungeon,
  getRecoveryZoneElapsedSeconds,
  getTitleEligibility,
  HUNTER_STAT_DESCRIPTIONS,
  loadHunterState,
  LOOT_CATALOG,
  markDailyStretchQuest,
  pauseRecoveryZone,
  recordSquadBossHit,
  RECOVERY_ZONE_TARGET_SECONDS,
  resumeRecoveryZone,
  SHOP_CATALOG,
  startRecoveryZone,
  summonShadowSoldier,
  syncAndClaimDailyQuests,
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
import { DEFAULT_TIMEZONE, formatDateInTimezone, getTodayDateString } from '../../lib/dateTime.ts';
import { HunterAcademicProgressPanel } from './HunterAcademicProgressPanel.tsx';
import { UnifiedRpgOverviewPanel } from './UnifiedRpgOverviewPanel.tsx';
import {
  getUnifiedRpgViewModel,
  loadCachedAuthoritativeStudyXp,
  saveCachedAuthoritativeStudyXp,
} from '../../features/gamification/unified/unifiedRpgViewModel.ts';
import {
  loadUnifiedServerSnapshot,
  saveUnifiedServerSnapshot,
  UNIFIED_RPG_UPDATED_EVENT,
  type UnifiedServerHydrationSnapshot,
} from '../../features/gamification/unified/unifiedRpgStore.ts';
import { UNIFIED_RANK_STAGES } from '../../features/gamification/unified/unifiedRpgEngine.ts';
import { COSMETIC_SHOP_CATALOG } from '../../features/gamification/unified/unifiedCoinWallet.ts';
import {
  CANONICAL_RELIC_ITEMS,
  CANONICAL_VAULT_ITEMS,
  LEGACY_UNMAPPED_ITEMS,
  createOperationRequestId,
} from '../../features/gamification/unified/canonicalCatalog.ts';
import {
  resolveUnlockedSkillEffects,
  resolveUnifiedStageArtwork,
  type EquipmentSlot,
} from '../../features/gamification/unified/unifiedSystemsEngine.ts';
import {
  emitSystemToast,
  GAME_MODE_EVENT,
  getThemeSkin,
  loadGameModeSettings,
  resolveOwnerUid,
  saveGameModeSettings,
  type GameModeSettings,
  type GameThemeId,
  type ThemeRankTier,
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
import { HunterRankArtwork } from './HunterRankArtwork.tsx';
import { PROGRESSION_UPDATED_EVENT } from '../../features/gamification/progressionDispatcher.ts';
import { getClaimedMissionTransactions } from '../../features/gamification/virusRpgEngine.ts';

function formatCountdownMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const HunterSystemView: React.FC = () => {
  const { user, firebaseUser, settings, refreshKey, showToast, setCurrentTab } = useApp();
  const uid = resolveOwnerUid(firebaseUser?.uid, user?.id);
  const userTimezone = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = getTodayDateString(userTimezone);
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
  const [resolvedMistakesCount, setResolvedMistakesCount] = useState(0);
  const [replay, setReplay] = useState<ExecutiveReplaySummary | null>(null);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [replaySlide, setReplaySlide] = useState(0);
  const [gameMode, setGameMode] = useState<GameModeSettings>(() => loadGameModeSettings(uid));
  const [recoveryNowMs, setRecoveryNowMs] = useState<number>(() => Date.now());

  // Event-driven confirmed animation state (never optimistic, never replayed on refresh)
  const lastAnimatedEventRef = useRef<string | null>(null);
  const actionLockRef = useRef<boolean>(false);
  // Retains a single operation requestId per failed summon intent across network retries;
  // generates a fresh UUID for every new deliberate summon (never uid+name+stat collision).
  const pendingSummonReqRef = useRef<{ signature: string; requestId: string } | null>(null);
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
  }, [uid, todayStr, refreshKey]);

  // Hydrate canonical Unified profile AND independent Study RPG baseline once per UID/refresh
  // (zero polling, zero new Firestore listeners, cancelled guard on UID switch).
  // NEVER substitute Unified profile.overallXp for Study RPG progress.totalXP.
  const [studyRpgXp, setStudyRpgXp] = useState<number | null>(null);
  const [studyRpgHydrated, setStudyRpgHydrated] = useState(false);
  const [studyRpgError, setStudyRpgError] = useState<string | null>(null);
  const [unifiedServerSnap, setUnifiedServerSnap] = useState<UnifiedServerHydrationSnapshot | null>(() =>
    loadUnifiedServerSnapshot(uid)
  );
  const [unifiedHydrated, setUnifiedHydrated] = useState(false);
  const [unifiedProfileLoading, setUnifiedProfileLoading] = useState(false);
  const [unifiedProfileVerified, setUnifiedProfileVerified] = useState(false);
  const [unifiedProfileError, setUnifiedProfileError] = useState<string | null>(null);
  const [unifiedRetrySeq, setUnifiedRetrySeq] = useState(0);
  const [cosmeticBusyId, setCosmeticBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setStudyRpgXp(null);
    setStudyRpgHydrated(false);
    setStudyRpgError(null);
    setUnifiedServerSnap(loadUnifiedServerSnapshot(uid));
    setUnifiedHydrated(false);
    setUnifiedProfileVerified(false);
    setUnifiedProfileError(null);
    if (!uid || uid === 'usr_guest' || uid.startsWith('gst_')) {
      setUnifiedHydrated(true);
      setStudyRpgHydrated(true);
      setUnifiedProfileLoading(false);
      return;
    }

    setUnifiedProfileLoading(true);
    void api
      .getUnifiedRpgProfile()
      .then((profile) => {
        if (cancelled) return;
        if (!profile) {
          setUnifiedProfileVerified(false);
          setUnifiedProfileError('Unified RPG profile response was empty.');
          return;
        }
        if (profile.ownerUid !== uid) {
          setUnifiedProfileVerified(false);
          setUnifiedProfileError('Server profile owner UID did not match the signed-in account.');
          return;
        }
        if (
          typeof profile.overallXp !== 'number' ||
          !Number.isFinite(profile.overallXp) ||
          profile.overallXp < 0
        ) {
          setUnifiedProfileVerified(false);
          setUnifiedProfileError('Server profile returned an invalid overall XP value.');
          return;
        }
        setUnifiedProfileError(null);
        setUnifiedServerSnap(profile);
        saveUnifiedServerSnapshot(uid, profile);
        setUnifiedProfileVerified(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setUnifiedProfileVerified(false);
          setUnifiedProfileError(
            err instanceof Error ? err.message : 'Could not load the Unified RPG profile.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setUnifiedHydrated(true);
          setUnifiedProfileLoading(false);
        }
      });

    void api
      .getGamificationProfile()
      .then((studyData) => {
        if (cancelled) return;
        const rawTotal = studyData?.progress?.totalXP;
        const ownerMatches =
          !studyData?.profile?.userId || studyData.profile.userId === uid;
        if (
          ownerMatches &&
          typeof rawTotal === 'number' &&
          Number.isFinite(rawTotal) &&
          rawTotal >= 0
        ) {
          const safeTotal = Math.floor(rawTotal);
          setStudyRpgXp(safeTotal);
          if (safeTotal > 0) {
            saveCachedAuthoritativeStudyXp(uid, safeTotal);
          }
          setStudyRpgError(null);
        } else {
          setStudyRpgXp(null);
          setStudyRpgError('Independent Study RPG XP baseline was unavailable.');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStudyRpgXp(null);
          setStudyRpgError(
            err instanceof Error ? err.message : 'Could not load Study RPG baseline.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setStudyRpgHydrated(true);
      });

    return () => {
      cancelled = true;
    };
  }, [uid, todayStr, refreshKey, unifiedRetrySeq]);

  useEffect(() => {
    const onUnifiedUpdate = () => {
      setUnifiedServerSnap(loadUnifiedServerSnapshot(uid));
    };
    window.addEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnifiedUpdate);
    return () => window.removeEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnifiedUpdate);
  }, [uid]);

  const unifiedVm = useMemo(
    () =>
      getUnifiedRpgViewModel({
        uid,
        worldId: gameMode.activeTheme,
        authoritativeStudyXp: studyRpgXp,
        authoritativeHydrated: studyRpgHydrated && unifiedHydrated,
        hunterState: hunter,
        serverSnapshot: unifiedServerSnap,
        serverSnapshotVerified: unifiedProfileVerified,
      }),
    [uid, gameMode.activeTheme, studyRpgXp, studyRpgHydrated, unifiedHydrated, hunter, unifiedServerSnap, unifiedProfileVerified]
  );

  const cachedStudyRpgXp = useMemo(
    () => loadCachedAuthoritativeStudyXp(uid),
    [uid, unifiedRetrySeq, refreshKey, studyRpgXp, unifiedServerSnap]
  );

  const localMissionBonusXp = useMemo(
    () =>
      getClaimedMissionTransactions(uid).reduce(
        (sum, tx) => sum + (Number(tx.amount) > 0 ? Math.floor(tx.amount) : 0),
        0
      ),
    [uid, refreshKey]
  );

  const heroMismatchNotice = useMemo(() => {
    if (unifiedProfileError) {
      return {
        kind: 'error' as const,
        text: `${
          unifiedServerSnap ? 'SYNC FAILED — STALE SNAPSHOT' : 'SYNC FAILED'
        }: ${unifiedProfileError}`,
      };
    }
    if (unifiedVm.xpSyncMismatch && unifiedVm.serverXp !== null && unifiedVm.studyRpgXp !== null) {
      return {
        kind: 'mismatch' as const,
        text: `SYNC MISMATCH — Unified Server: ${unifiedVm.serverXp.toLocaleString()} XP · Study RPG: ${unifiedVm.studyRpgXp.toLocaleString()} XP. Neither balance has been overwritten.`,
      };
    }
    if (
      unifiedVm.serverXp !== null &&
      cachedStudyRpgXp !== null &&
      cachedStudyRpgXp > 0 &&
      cachedStudyRpgXp !== unifiedVm.serverXp
    ) {
      return {
        kind: 'mismatch' as const,
        text: `XP Parity Notice — Unified Server: ${unifiedVm.serverXp.toLocaleString()} XP · Study RPG Hub: ${cachedStudyRpgXp.toLocaleString()} XP. Baseline reconciliation pending.`,
      };
    }
    return null;
  }, [unifiedProfileError, unifiedServerSnap, unifiedVm.xpSyncMismatch, unifiedVm.serverXp, unifiedVm.studyRpgXp, cachedStudyRpgXp]);

  useEffect(() => {
    const onProgressionUpdated = () => {
      setHunter(loadHunterState(uid, todayStr));
    };
    window.addEventListener(PROGRESSION_UPDATED_EVENT, onProgressionUpdated);
    return () => window.removeEventListener(PROGRESSION_UPDATED_EVENT, onProgressionUpdated);
  }, [uid, todayStr]);

  // Live 1-second tick ONLY while Recovery Zone timer is actively running
  useEffect(() => {
    if (!gameMode.gameModeEnabled || hunter.penaltyZone.status !== 'active') return;
    setRecoveryNowMs(Date.now());
    const id = window.setInterval(() => setRecoveryNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [gameMode.gameModeEnabled, hunter.penaltyZone.status]);

  // Quota-conscious data load: ONLY when Game Mode is ON; never refetches on tab or world switch
  useEffect(() => {
    if (!gameMode.gameModeEnabled) return;
    let active = true;
    setReplayError(null);
    Promise.all([
      api.getTasks().catch(() => []),
      api.getExpenses().catch(() => []),
      api.getIncomes().catch(() => []),
      api.getFocusSessions().catch(() => []),
      api.getStudyMistakes().catch(() => []),
    ])
      .then(([tasks, expenses, incomes, sessions, mistakes]) => {
        if (!active) return;

        const doneTasks = tasks.filter((t) => {
          if (t.deletedAt || t.status !== 'completed') return false;
          const stamp = t.completedAt || t.updatedAt;
          if (!stamp) return false;
          return formatDateInTimezone(stamp, userTimezone) === todayStr;
        }).length;

        const expCount = expenses.filter((e) => {
          if (e.deletedAt) return false;
          const rawDate = e.date || e.createdAt;
          if (!rawDate) return false;
          if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) return rawDate === todayStr;
          return formatDateInTimezone(rawDate, userTimezone) === todayStr;
        }).length;

        const resolvedTotal = mistakes.filter(
          (m) => !(m as { deletedAt?: string | null }).deletedAt && Boolean((m as { resolved?: boolean }).resolved)
        ).length;

        setTodayTasksDone(doneTasks);
        setTodayExpensesCount(expCount);
        setResolvedMistakesCount(resolvedTotal);

        // Sync & claim truthful once-per-day rewards for verified expenses & tasks
        const syncRes = syncAndClaimDailyQuests(
          uid,
          {
            verifiedTodayExpenseCount: expCount,
            verifiedTodayCompletedTaskCount: doneTasks,
          },
          todayStr
        );
        setHunter(syncRes.state);

        setReplay(
          buildExecutiveReplaySummary({
            uid,
            focusSessions: sessions,
            incomes,
            expenses,
            mistakes: mistakes as Array<{
              resolved?: boolean | null;
              resolvedAt?: string | null;
              updatedAt?: string | null;
              date?: string | null;
              deletedAt?: string | null;
            }>,
            timezone: userTimezone,
          })
        );
      })
      .catch((err) => {
        if (!active) return;
        setReplayError(err instanceof Error ? err.message : 'Unable to load weekly replay data.');
      });
    return () => {
      active = false;
    };
  }, [uid, todayStr, userTimezone, gameMode.gameModeEnabled, refreshKey]);

  const skin = useMemo(() => getThemeSkin(gameMode.activeTheme), [gameMode.activeTheme]);
  const world = useMemo(
    () => resolveWorldPresentation(gameMode.activeTheme),
    [gameMode.activeTheme]
  );
  const titleEligibility = useMemo(
    () => getTitleEligibility(hunter, { resolvedMistakesCount }),
    [hunter, resolvedMistakesCount]
  );
  const sRankAccess = useMemo(() => canCreateSRankGate(hunter), [hunter]);

  const recoveryClock = useMemo(
    () => getRecoveryZoneElapsedSeconds(hunter.penaltyZone, recoveryNowMs),
    [hunter.penaltyZone, recoveryNowMs]
  );
  const serverSkillEffects = useMemo(
    () => resolveUnlockedSkillEffects(unifiedServerSnap?.rpgState?.unlockedSkillIds ?? []),
    [unifiedServerSnap?.rpgState?.unlockedSkillIds]
  );
  const recoveryTargetSecs = hunter.penaltyZone.targetSeconds || RECOVERY_ZONE_TARGET_SECONDS;
  const recoveryRemainingSecs = Math.max(0, recoveryTargetSecs - recoveryClock.elapsedSeconds);
  const recoveryReadyToClaim =
    hunter.penaltyZone.active &&
    !recoveryClock.clockInvalid &&
    recoveryClock.elapsedSeconds >= recoveryTargetSecs;

  // Default-OFF clean minimal gate, or dedicated Academic Progress Panel when Academic Tracking is ON
  if (!gameMode.gameModeEnabled) {
    const activateGameMode = () => {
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
    };

    const toggleAcademicTracking = (enabled: boolean) => {
      const next: GameModeSettings = {
        ...gameMode,
        academicTrackingEnabled: enabled,
      };
      saveGameModeSettings(uid, next);
      setGameMode(next);
      showToast(
        enabled
          ? 'Academic Tracking ON (Combat Mode stays OFF).'
          : 'Academic Tracking OFF (earned progress preserved).',
        'info'
      );
    };

    if (gameMode.academicTrackingEnabled || gameMode.trackXpWhileOff) {
      return (
        <div className="space-y-4">
          <UnifiedRpgOverviewPanel
            worldId={gameMode.activeTheme}
            authoritativeStudyXp={studyRpgXp}
            authoritativeHydrated={studyRpgHydrated}
            studyRpgError={studyRpgError}
            studyRpgHubDiagnosticXp={cachedStudyRpgXp}
            localMissionBonusXp={localMissionBonusXp}
            hunterState={hunter}
            legacyCoins={hunter.coins}
            serverSnapshotVerified={unifiedProfileVerified}
            serverProfileError={unifiedProfileError}
            serverProfileLoading={unifiedProfileLoading}
            onRetryServerProfile={() => setUnifiedRetrySeq((n) => n + 1)}
            onOpenPassport={() => setCurrentTab('achievement_passport')}
          />
          <HunterAcademicProgressPanel
            uid={uid}
            hunter={hunter}
            timezone={userTimezone}
            academicTrackingEnabled={Boolean(gameMode.academicTrackingEnabled || gameMode.trackXpWhileOff)}
            gameModeEnabled={false}
            unifiedAcademicStats={unifiedVm.sourceAuthority === 'server_unified_rpg' ? unifiedVm.academic : null}
            onToggleAcademicTracking={toggleAcademicTracking}
            onActivateGameMode={activateGameMode}
            onOpenStudyOs={() => setCurrentTab('study')}
            onOpenStudyRpg={() => setCurrentTab('gamification')}
            onImportComplete={(nextState) => setHunter(nextState)}
          />
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <UnifiedRpgOverviewPanel
          worldId={gameMode.activeTheme}
          authoritativeStudyXp={studyRpgXp}
          authoritativeHydrated={studyRpgHydrated}
          studyRpgError={studyRpgError}
          studyRpgHubDiagnosticXp={cachedStudyRpgXp}
          localMissionBonusXp={localMissionBonusXp}
          hunterState={hunter}
          legacyCoins={hunter.coins}
          serverSnapshotVerified={unifiedProfileVerified}
          serverProfileError={unifiedProfileError}
          serverProfileLoading={unifiedProfileLoading}
          onRetryServerProfile={() => setUnifiedRetrySeq((n) => n + 1)}
          onOpenPassport={() => setCurrentTab('achievement_passport')}
        />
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
        <div className="flex flex-wrap justify-center gap-2">
          <ThemeButton variant="primary" onClick={activateGameMode}>
            <Sparkles className="h-4 w-4" /> Activate Game Mode
          </ThemeButton>
          <ThemeButton variant="secondary" onClick={() => toggleAcademicTracking(true)}>
            Enable Academic Tracking
          </ThemeButton>
        </div>
        <p className="text-[11px] opacity-65">
          Academic Tracking records Study OS progress while keeping Combat immersion OFF. Your Unified Character identity stays visible above.
        </p>
      </ThemeCard>
      </div>
    );
  }

  const tierBadgeTone: ThemeRankTier['badgeTone'] =
    unifiedVm.rankTierId === 'MONARCH'
      ? 'danger'
      : unifiedVm.rankTierId === 'S'
      ? 'warning'
      : unifiedVm.rankTierId === 'A'
      ? 'accent'
      : unifiedVm.rankTierId === 'B' || unifiedVm.rankTierId === 'C'
      ? 'info'
      : 'neutral';
  const unifiedRankCurrent: ThemeRankTier = {
    rank: unifiedVm.rankLabel,
    title: `${unifiedVm.rankTierId}-Tier · Stage ${unifiedVm.rankStageOrder}/21`,
    minPomodoros: 0,
    badgeTone: tierBadgeTone,
  };
  const currentMetaphor = world.tabMetaphors[tab];

  // Distinct layout geometry classes per World (P2 composition variety)
  const isMinimal = world.worldId === 'minimal_rpg';
  const isCyber = world.worldId === 'cyberpunk';
  const isSouls = world.worldId === 'soulsborne';
  const isJjk = world.worldId === 'jujutsu_kaisen';

  const statusGridClass = isMinimal
    ? 'space-y-4 max-w-3xl mx-auto'
    : isSouls
    ? 'space-y-5'
    : isCyber
    ? 'grid gap-4 lg:grid-cols-3'
    : isJjk
    ? 'grid gap-4 lg:grid-cols-2'
    : 'grid gap-4 lg:grid-cols-[1.15fr_1fr]';

  const questsBottomGridClass = isMinimal
    ? 'space-y-4 max-w-3xl mx-auto'
    : isSouls
    ? 'space-y-4'
    : isJjk
    ? 'grid gap-4 lg:grid-cols-2'
    : 'grid gap-4 lg:grid-cols-[1.4fr_1fr]';

  const dungeonsGridClass = isMinimal
    ? 'space-y-4 max-w-3xl mx-auto'
    : isCyber
    ? 'grid gap-4 lg:grid-cols-[1.5fr_1fr]'
    : 'grid gap-4 lg:grid-cols-[1.35fr_1fr]';

  const shopGridClass = isMinimal
    ? 'space-y-4 max-w-3xl mx-auto'
    : isSouls
    ? 'space-y-4'
    : 'grid gap-4 lg:grid-cols-2';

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

  const handleCreateDungeon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dungeonTitle.trim()) return;
    const title = dungeonTitle.trim();
    const isSignedIn = Boolean(uid && uid !== 'usr_guest' && !uid.startsWith('gst_'));
    if (isSignedIn) {
      if (actionLockRef.current) return;
      actionLockRef.current = true;
      try {
        const reqId = createOperationRequestId('gate');
        const serverRes = await api.createUnifiedDungeonWithResult({
          title,
          grade: dungeonGrade,
          requestId: reqId,
        });
        if (!serverRes.ok || !serverRes.data) {
          showToast(
            serverRes.statusCode === 401
              ? 'Sign in to open server Gates.'
              : serverRes.error || 'Unable to open this Gate on the server.',
            'error'
          );
          return;
        }
        const payload = serverRes.data;
        const snap = unifiedServerSnap ?? loadUnifiedServerSnapshot(uid);
        if (snap && payload.rpgState) {
          const nextSnap = { ...snap, rpgState: payload.rpgState };
          setUnifiedServerSnap(nextSnap);
          saveUnifiedServerSnapshot(uid, nextSnap);
        }
        if (payload.status === 'created') {
          setDungeonTitle('');
          triggerConfirmedBanner(
            `gate_${payload.run?.runId || reqId}`,
            `${skin.systemTag} Gate Opened`,
            `"${title}" (${dungeonGrade.toUpperCase()})${payload.run?.consumedKey ? ' • 1 Hidden Key consumed' : ''}`
          );
          showToast(`${skin.systemTag} Entered: "${title}"`, 'info');
        } else if (payload.status === 'duplicate') {
          setDungeonTitle('');
          showToast(`${skin.systemTag} Gate already created for this request.`, 'info');
        } else {
          showToast(payload.reason || 'Unable to open this gate.', 'error');
        }
      } finally {
        actionLockRef.current = false;
      }
      return;
    }

    const res = createHunterDungeon(uid, title, dungeonGrade);
    setHunter(res.state);
    if (!res.ok) {
      showToast(res.reason || 'Unable to open this gate.', 'error');
      return;
    }
    setDungeonTitle('');
    triggerConfirmedBanner(
      `gate_${res.state.dungeons[0]?.id || Date.now()}`,
      `${skin.systemTag} Gate Opened`,
      `"${title}" (${dungeonGrade.toUpperCase()})${res.consumedKey ? ' • 1 Hidden Key consumed' : ''}`
    );
    showToast(`${skin.systemTag} Entered: "${title}"`, 'info');
  };

  const handleClaimDungeon = async (runId: string, title: string) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const serverRes = await api.claimUnifiedDungeonWithResult(runId);
      if (!serverRes.ok || !serverRes.data) {
        showToast(serverRes.error || 'Unable to claim cleared Gate.', 'error');
        return;
      }
      const payload = serverRes.data;
      const snap = unifiedServerSnap ?? loadUnifiedServerSnapshot(uid);
      if (snap && payload.rpgState) {
        const nextSnap = { ...snap, rpgState: payload.rpgState };
        setUnifiedServerSnap(nextSnap);
        saveUnifiedServerSnapshot(uid, nextSnap);
      }
      if (payload.status === 'claimed') {
        showToast(`${skin.systemTag} Gate "${title}" cleared & recorded!`, 'success');
      } else if (payload.status === 'already_claimed') {
        showToast(`${skin.systemTag} Gate already claimed.`, 'info');
      } else {
        showToast(`${skin.systemTag} Complete all target sessions first.`, 'info');
      }
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleSummon = async (name: string, origin: string, stat: HunterStatKey) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const isSignedIn = Boolean(uid && uid !== 'usr_guest' && !uid.startsWith('gst_'));
      if (isSignedIn) {
        const cleanSig = `${uid}:${name.trim().toLowerCase()}:${origin.trim().toLowerCase()}:${stat}`;
        const requestId =
          pendingSummonReqRef.current?.signature === cleanSig
            ? pendingSummonReqRef.current.requestId
            : createOperationRequestId('sum');
        pendingSummonReqRef.current = { signature: cleanSig, requestId };

        const serverRes = await api.summonUnifiedLegionAllyWithResult({
          name,
          origin,
          bonusStat: stat,
          requestId,
        });
        if (!serverRes.ok || !serverRes.data) {
          if (serverRes.statusCode === 400 || serverRes.statusCode === 401 || serverRes.statusCode === 403) {
            pendingSummonReqRef.current = null;
          }
          showToast(
            serverRes.statusCode === 401
              ? 'Sign in to summon Legion allies.'
              : serverRes.error || 'Failed to reach server to summon ally. Retry keeps your request safe.',
            'error'
          );
          return;
        }
        const payload = serverRes.data;
        pendingSummonReqRef.current = null;
        const snap = unifiedServerSnap ?? loadUnifiedServerSnapshot(uid);
        if (snap && payload.rpgState) {
          const nextSnap = { ...snap, rpgState: payload.rpgState };
          setUnifiedServerSnap(nextSnap);
          saveUnifiedServerSnapshot(uid, nextSnap);
        }
        if (payload.status === 'summoned') {
          triggerConfirmedBanner(
            `summon_${payload.ally?.id || requestId}`,
            `${skin.systemTag} ${skin.allyLabel} Summoned`,
            `${name} joined your ${skin.allyPluralLabel} (+1 ${stat})`
          );
          showToast(`${skin.systemTag} Summoned ${skin.allyLabel} "${name}" (+1 ${stat})`, 'success');
          setSoldierName('');
          setSoldierOrigin('');
          return;
        }
        if (payload.status === 'duplicate') {
          showToast(`${skin.systemTag} Summon already processed for this request.`, 'info');
          setSoldierName('');
          setSoldierOrigin('');
          return;
        }
        if (payload.status === 'insufficient_stones') {
          showToast(`Requires 1 ${skin.stoneLabel} in your Universal Wallet.`, 'error');
          return;
        }
        showToast('Invalid summon request.', 'error');
        return;
      }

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

  const handleUseLoot = async (id: string) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const isSignedIn = Boolean(uid && uid !== 'usr_guest' && !uid.startsWith('gst_'));
      if (isSignedIn) {
        const requestId = createOperationRequestId(`use_${id}`);
        const serverRes = await api.useUnifiedRelicWithResult({ relicId: id, requestId });
        if (!serverRes.ok || !serverRes.data) {
          showToast(
            serverRes.statusCode === 401
              ? 'Sign in to use server relics.'
              : serverRes.error || 'Failed to use relic. Please retry.',
            'error'
          );
          return;
        }
        const payload = serverRes.data;
        const snap = unifiedServerSnap ?? loadUnifiedServerSnapshot(uid);
        if (snap && payload.rpgState) {
          const nextSnap = { ...snap, rpgState: payload.rpgState };
          setUnifiedServerSnap(nextSnap);
          saveUnifiedServerSnapshot(uid, nextSnap);
        }
        if (payload.status === 'used') {
          triggerConfirmedBanner(
            `loot_${id}_${requestId}`,
            `${skin.systemTag} Relic Activated`,
            payload.message
          );
          showToast(`${skin.systemTag} ${payload.message}`, 'success');
        } else {
          showToast(`${skin.systemTag} ${payload.message}`, 'info');
        }
        return;
      }

      if (!(id in LOOT_CATALOG)) {
        showToast('Item requires a signed-in server wallet.', 'info');
        return;
      }
      const res = useHunterLootItem(uid, id as LootItemId);
      setHunter(res.state);
      if (res.ok) {
        triggerConfirmedBanner(
          `loot_${id}_${res.state.updatedAt}`,
          `${skin.systemTag} Relic Activated`,
          res.message
        );
      }
      showToast(`${skin.systemTag} ${res.message}`, res.ok ? 'success' : 'info');
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleSpawnNextBoss = async () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const serverRes = await api.spawnNextUnifiedBoss(serverBoss?.bossId);
      if (!serverRes) {
        showToast('Failed to reach server to spawn next boss.', 'error');
        return;
      }
      const snap = unifiedServerSnap ?? loadUnifiedServerSnapshot(uid);
      if (snap && serverRes.rpgState) {
        const nextSnap = { ...snap, rpgState: serverRes.rpgState };
        setUnifiedServerSnap(nextSnap);
        saveUnifiedServerSnapshot(uid, nextSnap);
      }
      if (serverRes.status === 'spawned') {
        showToast(`${skin.systemTag} Next Boss spawned: ${serverRes.rpgState.activeBoss.name}`, 'success');
      } else if (serverRes.status === 'already_spawned') {
        showToast(`${skin.systemTag} Next Boss is already active.`, 'info');
      } else {
        showToast(`${skin.systemTag} Defeat the active Boss first.`, 'info');
      }
    } finally {
      actionLockRef.current = false;
    }
  };

  const isSignedInHunter = Boolean(uid && uid !== 'usr_guest' && !uid.startsWith('gst_'));
  const serverBoss = isSignedInHunter ? unifiedServerSnap?.rpgState?.activeBoss ?? null : null;

  const soloBossName = serverBoss
    ? serverBoss.name
    : hunter.weekendBoss.bossName === 'The Deadline'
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

  const bossMaxHp = serverBoss ? Math.max(1, serverBoss.maxHp) : hunter.weekendBoss.recommendedPomodoros;
  const bossDamageDealt = serverBoss
    ? Math.max(0, serverBoss.maxHp - serverBoss.currentHp)
    : hunter.weekendBoss.damageDealtPomodoros;
  const bossDefeated = serverBoss
    ? serverBoss.defeated
    : hunter.weekendBoss.status === 'defeated';
  const bossHpRemaining = Math.max(0, bossMaxHp - bossDamageDealt);
  const bossPct = Math.min(100, Math.round((bossDamageDealt / bossMaxHp) * 100));
  const squadBossPct = Math.min(
    100,
    Math.round((hunter.squadBoss.damageDealt / Math.max(1, hunter.squadBoss.totalHpPomodoros)) * 100)
  );

  const studyTopicDoneToday =
    hunter.academic?.completedTopicQuestsDateStr === todayStr &&
    (hunter.academic?.completedTopicQuestsToday ?? 0) >= 1;

  const dailyCompletedCount = [
    hunter.dailyQuests.pomodorosDone >= 4,
    todayExpensesCount >= 1,
    todayTasksDone >= 1,
    studyTopicDoneToday,
    hunter.dailyQuests.breakStretched,
  ].filter(Boolean).length;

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
        rankCurrent={unifiedRankCurrent}
        artworkRankId={resolveUnifiedStageArtwork(world.worldId, unifiedVm.rankStageId).artworkRankId}
        unifiedNextStage={unifiedVm.nextStage}
        rankProgressPct={unifiedVm.rankPromotionPercent}
        level={unifiedVm.overallLevel}
        xp={unifiedVm.currentLevelXp}
        xpCap={unifiedVm.levelXpRequired}
        xpPct={unifiedVm.progressPercent}
        totalPomodoros={unifiedVm.combat.verifiedFocusSessions}
        coins={unifiedVm.coins}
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

      {/* Compact Cross-Screen XP Parity / Sync Diagnostic Notice (never alters XP) */}
      {heroMismatchNotice && (
        <div
          role={heroMismatchNotice.kind === 'error' ? 'alert' : 'status'}
          data-testid="hunter-hero-sync-notice"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-100"
        >
          <span className="flex items-center gap-2 min-w-0 flex-1 break-words">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>{heroMismatchNotice.text}</span>
          </span>
          {heroMismatchNotice.kind === 'error' ? (
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() => setUnifiedRetrySeq((n) => n + 1)}
            >
              Retry
            </ThemeButton>
          ) : (
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() => setCurrentTab('gamification')}
            >
              Open Study RPG
            </ThemeButton>
          )}
        </div>
      )}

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

      {/* Distinct Tab Compositions with Complete ARIA Tabpanel Binding */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${world.worldId}-${tab}`}
          id={`hunter-tabpanel-${tab}`}
          role="tabpanel"
          aria-labelledby={`hunter-tab-${tab}`}
          initial={motionProfile.tabPanel.initial}
          animate={motionProfile.tabPanel.animate}
          exit={motionProfile.tabPanel.exit}
          transition={motionProfile.tabPanel.transition}
        >
          {/* TAB 1: STATUS & STATS */}
          {tab === 'status' && (
            <div className="space-y-5">
            <div className={statusGridClass}>
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-4`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-[11px] tracking-widest text-slate-400">
                      {isCyber ? 'TELEMETRY::PARAMETERS' : isSouls ? 'SANCTUARY ATTRIBUTES' : 'ATTRIBUTES DOSSIER'}
                    </div>
                    <h4 className="text-base font-bold text-white">Core Parameters</h4>
                    <p className="text-[11px] text-slate-400">
                      Local Hunter attributes (separate from Unified Skill Points)
                    </p>
                  </div>
                  <span
                    className="rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums shrink-0 whitespace-nowrap"
                    title="Local Hunter attribute points — distinct from Unified Skill Points (SP)"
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
                    {hunter.unspentStatPoints} Attr. Pts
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
                            aria-label={`Allocate +1 to ${HUNTER_STAT_DESCRIPTIONS[key].name}`}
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

              {/* Ascending 7-Rank Progression Gallery */}
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-4`}
                style={{ borderColor: world.palette.borderSubtle }}
                data-rank-progression-gallery={world.worldId}
                data-unified-rank-gallery="21-stage"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Crown className="h-4 w-4" style={{ color: world.palette.goldAccent }} />
                    <span>{skin.name} Unified Rank Ladder</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    Stage {unifiedVm.rankStageOrder}/21 · Lv.{unifiedVm.overallLevel}
                  </span>
                </div>

                {/* Current -> Next Unified Stage Summary Strip */}
                <div
                  className="rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3"
                  style={{
                    borderColor: world.palette.borderActive,
                    backgroundColor: `${world.palette.primaryAccent}14`,
                  }}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <HunterRankArtwork
                      worldId={world.worldId}
                      rankId={resolveUnifiedStageArtwork(world.worldId, unifiedVm.rankStageId).artworkRankId}
                      size="sm"
                      variant="emblem"
                      isCurrent
                      reducedMotion={reducedMotion}
                    />
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-slate-400">
                        Active Stage ({unifiedVm.rankStageOrder} of 21)
                      </div>
                      <div className="text-sm font-extrabold text-white truncate">
                        {unifiedVm.rankLabel}
                      </div>
                      <div className="text-[11px] text-slate-300 tabular-nums">
                        {unifiedVm.nextStageLabel
                          ? `Next: ${unifiedVm.nextStageLabel}${unifiedVm.eligibleForNextTrial ? ' · Trial Ready' : ''}`
                          : 'Maximum rank stage (Level continues infinitely)'}
                      </div>
                    </div>
                  </div>
                  <div className="w-full sm:w-32 space-y-1">
                    <div className="flex justify-between font-mono text-[10px] text-slate-300 tabular-nums">
                      <span>LV XP</span>
                      <span>{unifiedVm.progressPercent}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full transition-[width] duration-300"
                        style={{
                          width: `${unifiedVm.progressPercent}%`,
                          backgroundColor: world.palette.goldAccent,
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Canonical 21-Stage Unified Rank Gallery */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 text-xs max-h-96 overflow-y-auto pr-1">
                  {UNIFIED_RANK_STAGES.map((stage) => {
                    const art = resolveUnifiedStageArtwork(world.worldId, stage.id);
                    const isCurrent = stage.stageOrder === unifiedVm.rankStageOrder;
                    const isLocked = stage.stageOrder > unifiedVm.rankStageOrder;
                    const status = isCurrent ? 'current' : isLocked ? 'locked' : 'unlocked';
                    return (
                      <div
                        key={stage.id}
                        data-rank-card={stage.id}
                        data-rank-status={status}
                        className="flex items-center gap-2.5 rounded-xl border px-2.5 py-2 transition-colors"
                        style={{
                          borderColor: isCurrent
                            ? world.palette.borderActive
                            : !isLocked
                            ? 'rgba(255,255,255,0.16)'
                            : 'rgba(255,255,255,0.06)',
                          backgroundColor: isCurrent
                            ? `${world.palette.primaryAccent}22`
                            : !isLocked
                            ? 'rgba(255,255,255,0.04)'
                            : 'rgba(2,6,23,0.35)',
                          opacity: isLocked ? 0.65 : 1,
                        }}
                      >
                        <HunterRankArtwork
                          worldId={world.worldId}
                          rankId={art.artworkRankId}
                          size="xs"
                          variant="card"
                          locked={isLocked}
                          isCurrent={isCurrent}
                          showGlow={isCurrent}
                          reducedMotion={reducedMotion}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              className="font-mono font-bold truncate"
                              style={{
                                color: isCurrent
                                  ? world.palette.goldAccent
                                  : !isLocked
                                  ? world.palette.primaryAccent
                                  : '#94A3B8',
                              }}
                            >
                              {art.displayLabel}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
                              {stage.stageOrder}/21
                            </span>
                          </div>
                          <div className="truncate text-[11px] font-medium text-slate-200">
                            {isCurrent
                              ? 'CURRENT'
                              : !isLocked
                              ? 'UNLOCKED'
                              : `Lv.${stage.minLevel}+${stage.trialRequired ? ' · Trial' : ''}`}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* System Transmission Log (Read-only verified feed; no manual cheat button) */}
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3 ${
                  !isCyber && !isMinimal && !isSouls ? 'lg:col-span-2' : ''
                }`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Bell className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                    <span>{skin.systemTag} Transmissions</span>
                  </div>
                  <ThemeBadge tone="neutral">Verified Focus Feed</ThemeBadge>
                </div>
                {hunter.notifications.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Complete a work session in the Focus Timer to earn verified EXP,{' '}
                    {skin.currencyLabel}, and loot drops. Manual history logs do not award Game Mode
                    progression.
                  </p>
                ) : (
                  <div className="max-h-[200px] space-y-2 overflow-y-auto pr-1 text-xs">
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
            <UnifiedRpgOverviewPanel
              worldId={gameMode.activeTheme}
              authoritativeStudyXp={studyRpgXp}
              authoritativeHydrated={studyRpgHydrated}
              studyRpgError={studyRpgError}
              studyRpgHubDiagnosticXp={cachedStudyRpgXp}
              localMissionBonusXp={localMissionBonusXp}
              hunterState={hunter}
              legacyCoins={hunter.coins}
              serverSnapshotVerified={unifiedProfileVerified}
              serverProfileError={unifiedProfileError}
              serverProfileLoading={unifiedProfileLoading}
              onRetryServerProfile={() => setUnifiedRetrySeq((n) => n + 1)}
              onOpenPassport={() => setCurrentTab('achievement_passport')}
            />
            {/* Unified Academic Progression Panel (same component in Game Mode ON & OFF) */}
            <HunterAcademicProgressPanel
              uid={uid}
              hunter={hunter}
              timezone={userTimezone}
              academicTrackingEnabled={Boolean(gameMode.academicTrackingEnabled)}
              gameModeEnabled={true}
              unifiedAcademicStats={unifiedVm.sourceAuthority === 'server_unified_rpg' ? unifiedVm.academic : null}
              onOpenStudyOs={() => setCurrentTab('study')}
              onOpenStudyRpg={() => setCurrentTab('gamification')}
              onImportComplete={(nextState) => setHunter(nextState)}
            />

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-400/25 bg-slate-900/70 px-4 py-3 text-xs">
              <div className="flex items-center gap-2.5 text-slate-200">
                <QrCode className="h-4 w-4 text-sky-400 shrink-0" />
                <span>Share your rank &amp; milestones via QR</span>
              </div>
              <ThemeButton
                variant="secondary"
                size="sm"
                onClick={() => setCurrentTab('achievement_passport')}
              >
                Open Achievement Passport →
              </ThemeButton>
            </div>
            </div>
          )}

          {/* TAB 2: DAILY QUESTS & BOSS */}
          {tab === 'quests' && (
            <div className="space-y-4">
              {/* Featured Boss Encounter Warboard */}
              <div
                className={`${world.frameClassName} p-5 text-slate-100 grid gap-4 ${
                  isMinimal ? 'grid-cols-1 max-w-3xl mx-auto' : 'lg:grid-cols-[1.3fr_1fr]'
                }`}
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
                    <ThemeBadge tone={bossDefeated ? 'success' : 'danger'}>
                      {bossDefeated ? 'DEFEATED' : `${unifiedVm.rankLabel} RAID`}
                    </ThemeBadge>
                  </div>

                  <div>
                    <h4 className="text-lg font-extrabold text-white">"{soloBossName}"</h4>
                    <p className="text-xs text-slate-300">
                      {serverBoss
                        ? `Server-Verified Boss · Phase: ${serverBoss.phase.replace('_', ' ').toUpperCase()}`
                        : `Recommended Power: ${bossMaxHp} Verified Pomodoros`} •
                      Reward: <span className="text-amber-300 font-semibold">{soloRewardItem}</span>
                    </p>
                    {serverBoss && (serverSkillEffects.academicBossDamageBonus > 0 || serverSkillEffects.combatBossDamageBonus > 0) && (
                      <p className="mt-1 text-[11px] font-mono text-cyan-300">
                        Active Skill Bonuses: +{serverSkillEffects.academicBossDamageBonus} Academic DMG · +{serverSkillEffects.combatBossDamageBonus} Combat DMG (0 XP multiplier)
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5 text-xs tabular-nums">
                    <div className="flex justify-between font-semibold text-slate-200">
                      <span>
                        Boss HP Progress: {bossDamageDealt} / {bossMaxHp}
                      </span>
                      <span className="text-rose-300">{bossHpRemaining} remaining</span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-rose-600 to-amber-400 transition-[width] duration-300"
                        style={{ width: `${bossPct}%` }}
                      />
                    </div>
                    {serverBoss && bossDefeated && (
                      <div className="pt-2">
                        <ThemeButton
                          size="sm"
                          variant="primary"
                          onClick={handleSpawnNextBoss}
                        >
                          Spawn Next Boss
                        </ThemeButton>
                      </div>
                    )}
                  </div>
                </div>

                {/* Personal Raid (Local Squad Simulation) — Truthful Local-Only Disclosure */}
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
                      PERSONAL RAID (LOCAL SIMULATION)
                    </span>
                    <ThemeButton
                      size="sm"
                      variant="secondary"
                      aria-label="Log Practice Hit in Personal Raid"
                      onClick={() => {
                        const next = recordSquadBossHit(uid, 'You', 1);
                        setHunter(next);
                        triggerConfirmedBanner(
                          `squad_hit_${next.squadBoss.damageDealt}_${next.updatedAt}`,
                          `${skin.systemTag} Practice Strike Logged`,
                          `Dealt +1 practice hit to ${squadBossName}`
                        );
                        showToast(`${skin.systemTag} Practice hit logged (+1 local damage).`, 'success');
                      }}
                    >
                      Log Practice Hit
                    </ThemeButton>
                  </div>
                  <div className="font-bold text-white">{squadBossName}</div>
                  <div className="text-slate-300 tabular-nums">
                    Local Squad "{squadName}" • {hunter.squadBoss.damageDealt} /{' '}
                    {hunter.squadBoss.totalHpPomodoros} Hits ({squadBossPct}%)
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
                  <p className="text-[11px] text-slate-400">
                    Local to this browser/device; other members do not sync.
                  </p>
                  {hunter.squadBoss.hitLog.slice(0, 2).map((h, i) => (
                    <div key={i} className="text-[11px] text-slate-300">
                      • {h.memberName} logged {h.damage} practice hit
                    </div>
                  ))}
                </div>
              </div>

              {/* Daily Directives Log + Verified 15-Minute Recovery Zone */}
              <div className={questsBottomGridClass}>
                <div
                  className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                  style={{ borderColor: world.palette.borderSubtle }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-white">
                      <Flame className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                      <span>Daily Directives — {todayStr}</span>
                    </div>
                    <ThemeBadge tone="neutral">{dailyCompletedCount}/5 Done</ThemeBadge>
                  </div>

                  <div className="space-y-2 text-xs">
                    {[
                      {
                        done: hunter.dailyQuests.pomodorosDone >= 4,
                        claimed: hunter.dailyQuests.claimed.pomodoro,
                        text: `Complete 4 verified Pomodoro sessions (${Math.min(4, hunter.dailyQuests.pomodorosDone)}/4)`,
                        reward: '+100 XP',
                        actionLabel: 'Start Focus →',
                        actionTab: 'focus' as const,
                      },
                      {
                        done: todayExpensesCount >= 1,
                        claimed: hunter.dailyQuests.claimed.expense,
                        text: `Log a daily expense (${todayExpensesCount} today)`,
                        reward: `+30 ${skin.currencyLabel}`,
                        actionLabel: 'Log Expense →',
                        actionTab: 'transactions' as const,
                      },
                      {
                        done: todayTasksDone >= 1,
                        claimed: hunter.dailyQuests.claimed.task,
                        text: `Complete a task today (${todayTasksDone} done)`,
                        reward: `+1 ${skin.stoneLabel}`,
                        actionLabel: 'Open Tasks →',
                        actionTab: 'tasks' as const,
                      },
                      {
                        done:
                          hunter.academic?.completedTopicQuestsDateStr === todayStr &&
                          (hunter.academic?.completedTopicQuestsToday ?? 0) >= 1,
                        claimed:
                          hunter.academic?.completedTopicQuestsDateStr === todayStr &&
                          (hunter.academic?.completedTopicQuestsToday ?? 0) >= 1,
                        text: `Master 1 Study OS Topic today (${
                          hunter.academic?.completedTopicQuestsDateStr === todayStr
                            ? Math.min(1, hunter.academic?.completedTopicQuestsToday ?? 0)
                            : 0
                        }/1)`,
                        reward: '+25 Acad. XP',
                        actionLabel: 'Open Study OS →',
                        actionTab: 'study' as const,
                      },
                    ].map((q, idx) => (
                      <div
                        key={idx}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-3"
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
                        <div className="flex items-center gap-2 shrink-0">
                          <ThemeBadge tone={q.claimed ? 'success' : 'neutral'}>
                            {q.claimed ? `${q.reward} Claimed` : q.reward}
                          </ThemeBadge>
                          <button
                            type="button"
                            onClick={() => setCurrentTab(q.actionTab)}
                            className="cursor-pointer rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-white/10"
                          >
                            {q.actionLabel}
                          </button>
                        </div>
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
                      <div>
                        <div
                          className={
                            hunter.dailyQuests.breakStretched
                              ? 'text-emerald-200 font-medium'
                              : 'text-slate-200'
                          }
                        >
                          {hunter.dailyQuests.breakStretched ? '☑' : '☐'} Stretch during a focus break
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Self-reported wellness check-in (once per day)
                        </div>
                      </div>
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

                {/* Verified 15-Minute Recovery Zone */}
                <div
                  className={`${world.frameClassName} p-5 text-slate-100 flex flex-col justify-between gap-4`}
                  style={{ borderColor: 'rgba(245, 158, 11, 0.35)' }}
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold tracking-widest text-amber-300">
                        RECOVERY ZONE (15M SPRINT)
                      </span>
                      <ThemeBadge
                        tone={
                          hunter.penaltyZone.status === 'active'
                            ? 'warning'
                            : hunter.penaltyZone.status === 'paused'
                            ? 'info'
                            : hunter.penaltyZone.status === 'completed'
                            ? 'success'
                            : 'neutral'
                        }
                      >
                        {hunter.penaltyZone.status.toUpperCase()}
                      </ThemeBadge>
                    </div>
                    <h4 className="text-base font-bold text-white">Optional 15-Minute Recovery Sprint</h4>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {hunter.penaltyZone.active
                        ? 'Stay focused for a full 15 minutes (900 seconds) to claim +50 XP. Timer state persists locally across reloads.'
                        : 'Need a low-friction reset? Start an optional 15-minute Recovery Sprint to rebuild momentum and earn +50 XP once verified.'}
                    </p>

                    {hunter.penaltyZone.active && (
                      <div className="rounded-xl border border-amber-400/30 bg-black/35 p-3 space-y-1.5 text-xs tabular-nums">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1.5 text-slate-300">
                            <Clock className="h-3.5 w-3.5 text-amber-300" />
                            {recoveryReadyToClaim ? 'Verified Complete' : 'Remaining'}
                          </span>
                          <span className="font-mono text-sm font-bold text-amber-300">
                            {formatCountdownMmSs(recoveryRemainingSecs)}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                          <div
                            className="h-full rounded-full bg-amber-400 transition-[width] duration-300"
                            style={{
                              width: `${Math.min(100, Math.round((recoveryClock.elapsedSeconds / recoveryTargetSecs) * 100))}%`,
                            }}
                          />
                        </div>
                        {recoveryClock.clockInvalid && (
                          <div className="text-[11px] text-rose-300">
                            System clock moved backward; elapsed time cannot be verified.
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {hunter.penaltyZone.active ? (
                      <>
                        {hunter.penaltyZone.status === 'active' ? (
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setHunter(pauseRecoveryZone(uid));
                            }}
                          >
                            <Pause className="h-3.5 w-3.5" /> Pause
                          </ThemeButton>
                        ) : (
                          <ThemeButton
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setRecoveryNowMs(Date.now());
                              setHunter(resumeRecoveryZone(uid));
                            }}
                          >
                            <Play className="h-3.5 w-3.5" /> Resume
                          </ThemeButton>
                        )}
                        <ThemeButton
                          size="sm"
                          variant="primary"
                          disabled={!recoveryReadyToClaim}
                          onClick={() => {
                            const res = completePenaltyZone(uid);
                            setHunter(res.state);
                            if (res.ok) {
                              triggerConfirmedBanner(
                                `penalty_clear_${res.state.updatedAt}`,
                                `${skin.systemTag} Recovery Sprint Cleared`,
                                'Verified 15-minute sprint complete (+50 XP)'
                              );
                              showToast(
                                `${skin.systemTag} Recovery Sprint cleared! +50 XP awarded.`,
                                'success'
                              );
                            } else {
                              showToast(res.reason || 'Complete the full 15 minutes first.', 'error');
                            }
                          }}
                        >
                          {recoveryReadyToClaim
                            ? 'Claim +50 XP'
                            : `Wait ${formatCountdownMmSs(recoveryRemainingSecs)}`}
                        </ThemeButton>
                        <ThemeButton
                          size="sm"
                          variant="ghost"
                          aria-label="Abandon Recovery Sprint"
                          onClick={() => {
                            setHunter(abandonRecoveryZone(uid));
                            showToast('Recovery Sprint canceled.', 'info');
                          }}
                        >
                          <X className="h-3.5 w-3.5" /> Cancel
                        </ThemeButton>
                      </>
                    ) : (
                      <ThemeButton
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const now = Date.now();
                          setRecoveryNowMs(now);
                          setHunter(startRecoveryZone(uid, undefined, todayStr, now));
                          showToast(
                            `${skin.systemTag} 15-minute Recovery Sprint started.`,
                            'info'
                          );
                        }}
                      >
                        <Play className="h-3.5 w-3.5" /> Start 15m Recovery Sprint
                      </ThemeButton>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: DUNGEONS & LOOT */}
          {tab === 'dungeons' && (
            <div className={dungeonsGridClass}>
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-4`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-white flex-wrap">
                    <Shield className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                    <span>{skin.tabLabels.dungeons} — Active Portals</span>
                    <ThemeBadge tone={isSignedInHunter ? 'info' : 'neutral'}>
                      {isSignedInHunter
                        ? unifiedVm.walletHydrated
                          ? 'Server Synced'
                          : 'Syncing…'
                        : 'Local / Offline'}
                    </ThemeBadge>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    Keys:{' '}
                    {isSignedInHunter
                      ? (unifiedServerSnap?.rpgState?.relicInventory?.hidden_dungeon_key ?? 0) +
                        (unifiedServerSnap?.rpgState?.relicInventory?.dungeon_key ?? 0)
                      : hunter.loot.hidden_dungeon_key || 0}
                  </span>
                </div>

                {isSignedInHunter && unifiedServerSnap?.rpgState?.activeDungeon && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-400/25 bg-indigo-950/35 px-3 py-2 text-xs">
                    <span className="font-semibold text-indigo-200">
                      Focus Spire ({unifiedServerSnap.rpgState.activeDungeon.tier.toUpperCase()})
                    </span>
                    <span className="font-mono text-indigo-300 tabular-nums">
                      Floor {unifiedServerSnap.rpgState.activeDungeon.currentFloor} • Max Cleared:{' '}
                      {unifiedServerSnap.rpgState.activeDungeon.maxClearedFloor}
                    </span>
                  </div>
                )}

                {(() => {
                  const serverKeys =
                    (unifiedServerSnap?.rpgState?.relicInventory?.hidden_dungeon_key ?? 0) +
                    (unifiedServerSnap?.rpgState?.relicInventory?.dungeon_key ?? 0);
                  const serverViaRank = unifiedVm.combat.verifiedFocusSessions >= 300;
                  const effectiveSRank = isSignedInHunter
                    ? {
                        allowed: unifiedVm.walletHydrated && (serverViaRank || serverKeys >= 1),
                        viaRank: serverViaRank,
                        viaKey: !serverViaRank && serverKeys >= 1,
                        reason: 'Requires 300 verified focus sessions or 1 Hidden Dungeon Key in Server Wallet.',
                      }
                    : sRankAccess;
                  const serverRuns = unifiedServerSnap?.rpgState?.dungeonRuns ?? [];
                  return (
                    <>
                      <form onSubmit={(e) => void handleCreateDungeon(e)} className="space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <input
                            type="text"
                            value={dungeonTitle}
                            onChange={(e) => setDungeonTitle(e.target.value)}
                            placeholder="Project or exam challenge name..."
                            aria-label="Challenge name"
                            className="ff-input flex-1 min-w-[180px]"
                          />
                          <select
                            value={dungeonGrade}
                            onChange={(e) => setDungeonGrade(e.target.value as GateGrade)}
                            aria-label="Challenge gate grade"
                            className="ff-input"
                          >
                            <option value="normal">Standard Gate (4 Pomodoros)</option>
                            <option value="hard">Hard Gate (8 Pomodoros)</option>
                            <option value="s_rank">
                              S-Rank Gate (12 Pomodoros{effectiveSRank.allowed ? '' : ' — Locked'})
                            </option>
                          </select>
                          <ThemeButton
                            type="submit"
                            variant="primary"
                            disabled={
                              !dungeonTitle.trim() ||
                              (isSignedInHunter && !unifiedVm.walletHydrated) ||
                              (dungeonGrade === 's_rank' && !effectiveSRank.allowed)
                            }
                          >
                            Open Challenge
                          </ThemeButton>
                        </div>
                        {dungeonGrade === 's_rank' && (
                          <p className="text-[11px] text-amber-300/90">
                            {effectiveSRank.allowed
                              ? effectiveSRank.viaRank
                                ? 'Unlocked via Rank A+ standing (no key required).'
                                : 'Unlocked via 1 Hidden Dungeon Key (consumed when opening).'
                              : effectiveSRank.reason}
                          </p>
                        )}
                      </form>

                      {isSignedInHunter && hunter.dungeons.length > 0 && (
                        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200/90">
                          {hunter.dungeons.length} legacy local Gate record(s) preserved safely for migration preview.
                        </div>
                      )}

                      <div className={`grid gap-3 ${isMinimal ? 'grid-cols-1' : 'sm:grid-cols-2'} text-xs`}>
                        {isSignedInHunter ? (
                          serverRuns.length === 0 ? (
                            <div className="sm:col-span-2 rounded-xl border border-dashed border-white/15 bg-black/25 p-6 text-center text-xs text-slate-400">
                              No server-synced Gates open yet. Create your first Gate above — verified focus sessions advance the first active Gate automatically.
                            </div>
                          ) : (
                            serverRuns.map((d) => {
                              const pct = Math.min(
                                100,
                                Math.round(
                                  (d.completedVerifiedSessions / Math.max(1, d.targetVerifiedSessions)) * 100
                                )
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
                                  key={d.runId}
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
                                        {d.completedVerifiedSessions} / {d.targetVerifiedSessions}p ({pct}%)
                                      </span>
                                    </div>
                                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                                      <div
                                        className="h-full rounded-full transition-[width] duration-300"
                                        style={{ width: `${pct}%`, backgroundColor: gateAccent }}
                                      />
                                    </div>
                                  </div>
                                  {d.status === 'cleared' && (
                                    <ThemeButton
                                      size="sm"
                                      variant={d.rewardClaimed ? 'secondary' : 'primary'}
                                      disabled={d.rewardClaimed}
                                      onClick={() => void handleClaimDungeon(d.runId, d.title)}
                                    >
                                      {d.rewardClaimed ? 'Clear Recorded' : 'Confirm Gate Clear'}
                                    </ThemeButton>
                                  )}
                                </div>
                              );
                            })
                          )
                        ) : (
                          hunter.dungeons.map((d) => {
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
                          })
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Relic & Loot Vault */}
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex items-center justify-between gap-2 text-sm font-bold text-white">
                  <div className="flex items-center gap-2">
                    <Gift className="h-4 w-4 text-emerald-400" />
                    <span>Relic &amp; Loot Vault</span>
                  </div>
                  <ThemeBadge tone={isSignedInHunter ? 'info' : 'neutral'}>
                    {isSignedInHunter ? 'Server Wallet' : 'Local / Offline'}
                  </ThemeBadge>
                </div>
                <div className="space-y-2 text-xs">
                  {isSignedInHunter ? (
                    <>
                      {CANONICAL_VAULT_ITEMS.map((item) => {
                        const inv = unifiedServerSnap?.rpgState?.relicInventory ?? {};
                        const aliasCount = item.legacyAliases.reduce(
                          (sum, alias) => sum + (inv[alias] || 0),
                          0
                        );
                        const count = (inv[item.id] || 0) + aliasCount;
                        const canUse = item.allowedOperations.includes('use');
                        const displayName =
                          item.id === 'shadow_stone' ? skin.stoneLabel : item.displayName;
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 p-3"
                          >
                            <div>
                              <div className="font-bold text-slate-100 tabular-nums">
                                {displayName} × {count}
                              </div>
                              <div className="text-[11px] text-slate-400">{item.description}</div>
                            </div>
                            <ThemeButton
                              size="sm"
                              variant="secondary"
                              aria-label={`Use ${displayName}`}
                              disabled={!canUse || count <= 0 || !unifiedVm.walletHydrated}
                              onClick={() => void handleUseLoot(item.id)}
                            >
                              {canUse ? 'Use' : item.id === 'shadow_stone' ? 'Legion' : 'Stored'}
                            </ThemeButton>
                          </div>
                        );
                      })}
                      {LEGACY_UNMAPPED_ITEMS.some(
                        (u) =>
                          u.sourceCatalog === 'LOOT_CATALOG' &&
                          (hunter.loot[u.legacyId as LootItemId] || 0) > 0
                      ) && (
                        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200/90">
                          Legacy local loot items are preserved in offline archive pending catalog approval.
                        </div>
                      )}
                    </>
                  ) : (
                    (Object.keys(LOOT_CATALOG) as LootItemId[]).map((id) => {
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
                            aria-label={`Use ${displayName}`}
                            disabled={count <= 0 || id === 'shadow_stone'}
                            onClick={() => void handleUseLoot(id)}
                          >
                            Use
                          </ThemeButton>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: SHADOW LEGION */}
          {tab === 'legion' && (() => {
            const serverStoneCount = unifiedServerSnap?.rpgState?.relicInventory?.shadow_stone ?? 0;
            const legionStoneCount = isSignedInHunter
              ? unifiedVm.walletHydrated
                ? serverStoneCount
                : 0
              : hunter.loot.shadow_stone || 0;
            const displayRoster = isSignedInHunter
              ? unifiedServerSnap?.rpgState?.legionSoldiers ?? []
              : hunter.soldiers;
            const canSummonNow =
              (!isSignedInHunter || unifiedVm.walletHydrated) && legionStoneCount >= 1;
            const activeBonusByStat: Record<string, number> = { STR: 0, INT: 0, VIT: 0, AGI: 0, LUK: 0 };
            const seenAllyIds = new Set<string>();
            for (const ally of displayRoster) {
              if (!ally?.id || seenAllyIds.has(ally.id)) continue;
              const statKey = String(ally.bonusStat || '').toUpperCase();
              if (!(statKey in activeBonusByStat)) continue;
              const amt = Number(ally.bonusAmount);
              if (!Number.isFinite(amt) || amt <= 0) continue;
              seenAllyIds.add(ally.id);
              activeBonusByStat[statKey] = Math.min(25, activeBonusByStat[statKey] + Math.round(amt));
            }
            const activeStatEntries = Object.entries(activeBonusByStat).filter(([, v]) => v > 0);
            const activeCombatBossDmg = Math.floor((activeBonusByStat.STR || 0) / 3);
            const activeAcademicBossDmg = Math.floor((activeBonusByStat.INT || 0) / 3);

            return (
            <div className={`space-y-4 ${isMinimal ? 'max-w-3xl mx-auto' : ''}`}>
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-white flex-wrap">
                    <Sparkles className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                    <span>Summoning Altar — Extract {skin.allyLabel}</span>
                    <ThemeBadge tone={isSignedInHunter ? 'info' : 'neutral'}>
                      {isSignedInHunter
                        ? unifiedVm.walletHydrated
                          ? 'Server Synced'
                          : 'Syncing…'
                        : 'Local / Offline'}
                    </ThemeBadge>
                  </div>
                  <ThemeBadge tone="accent">
                    <span className="whitespace-nowrap">
                      {skin.stoneLabel}s:{' '}
                      {isSignedInHunter && !unifiedVm.walletHydrated ? '—' : legionStoneCount}
                    </span>
                  </ThemeBadge>
                </div>

                <div className="flex flex-wrap gap-2">
                  {skin.presetAllies.map((p) => (
                    <ThemeButton
                      key={p.name}
                      size="sm"
                      variant="secondary"
                      disabled={!canSummonNow}
                      onClick={() => void handleSummon(p.name, p.origin, p.stat)}
                    >
                      Summon {p.name} (+1 {p.stat})
                    </ThemeButton>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!soldierName.trim()) return;
                    void handleSummon(soldierName, soldierOrigin || 'Personal Milestone', soldierStat);
                  }}
                  className="grid gap-2 sm:grid-cols-4 pt-1"
                >
                  <input
                    type="text"
                    value={soldierName}
                    onChange={(e) => setSoldierName(e.target.value)}
                    placeholder={`${skin.allyLabel} name...`}
                    aria-label={`${skin.allyLabel} name`}
                    className="ff-input"
                  />
                  <input
                    type="text"
                    value={soldierOrigin}
                    onChange={(e) => setSoldierOrigin(e.target.value)}
                    placeholder="Habit/task origin..."
                    aria-label="Origin milestone"
                    className="ff-input"
                  />
                  <select
                    value={soldierStat}
                    onChange={(e) => setSoldierStat(e.target.value as HunterStatKey)}
                    aria-label="Stat bonus"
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
                    disabled={!canSummonNow || !soldierName.trim()}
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
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Users className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
                    <span>
                      {skin.allyPluralLabel} Plinth Hall ({displayRoster.length})
                    </span>
                  </div>
                  {isSignedInHunter && hunter.soldiers.length > 0 && (
                    <span className="text-[11px] text-amber-200/90">
                      {hunter.soldiers.length} legacy local ally record(s) preserved for migration preview
                    </span>
                  )}
                </div>
                {activeStatEntries.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-500/8 px-3 py-2 text-[11px] font-mono">
                    <span className="font-bold text-amber-300 uppercase tracking-wider">
                      {isSignedInHunter ? 'Active Server Bonuses:' : 'Local Passive Preview:'}
                    </span>
                    {activeStatEntries.map(([stat, val]) => (
                      <span
                        key={stat}
                        className="rounded border border-amber-400/35 bg-slate-950/70 px-1.5 py-0.5 font-bold text-amber-200"
                      >
                        +{val} {stat}
                      </span>
                    ))}
                    {(activeCombatBossDmg > 0 || activeAcademicBossDmg > 0) && (
                      <span className="text-emerald-300 font-semibold">
                        {activeCombatBossDmg > 0 ? `+${activeCombatBossDmg} Combat Boss DMG` : ''}
                        {activeCombatBossDmg > 0 && activeAcademicBossDmg > 0 ? ' · ' : ''}
                        {activeAcademicBossDmg > 0 ? `+${activeAcademicBossDmg} Academic Boss DMG` : ''}
                      </span>
                    )}
                  </div>
                )}
                {displayRoster.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/15 bg-black/25 p-8 text-center space-y-1.5">
                    <div className="font-mono text-xs font-bold tracking-widest text-slate-400">
                      ARCHIVE EMPTY
                    </div>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      No {skin.allyPluralLabel} have been summoned yet. Earn a {skin.stoneLabel} via
                      verified Pomodoros or Daily Quests and extract your first ally above.
                    </p>
                  </div>
                ) : (
                  <div
                    className={`grid gap-3 ${
                      isMinimal ? 'grid-cols-1 sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'
                    } text-xs`}
                  >
                    {displayRoster.map((s) => (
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
            );
          })()}

          {/* TAB 5: SHOP & TITLES */}
          {tab === 'shop' && (
            <div className="space-y-4">
              {/* Universal Coin Wallet Cosmetic Shop (Server-Persisted, Zero XP Multipliers) */}
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderActive }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm font-bold text-white">
                        Universal Cosmetic Shop
                      </h4>
                      <ThemeBadge tone={isSignedInHunter ? 'info' : 'neutral'}>
                        {isSignedInHunter
                          ? unifiedVm.walletHydrated
                            ? 'Server Wallet'
                            : 'Syncing…'
                          : 'Local / Offline'}
                      </ThemeBadge>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Cosmetic-only items synced across devices via your Universal Coin Wallet (0 XP multipliers).
                    </p>
                  </div>
                  <span
                    className="rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums"
                    style={{
                      borderColor: `${world.palette.goldAccent}66`,
                      backgroundColor: `${world.palette.goldAccent}18`,
                      color: world.palette.goldAccent,
                    }}
                  >
                    {unifiedVm.coins} Universal Coins
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                  {COSMETIC_SHOP_CATALOG.map((item) => {
                    const owned = unifiedVm.inventory.ownedItemIds.includes(item.id);
                    const slot: EquipmentSlot = item.slot;
                    const equipped = unifiedVm.inventory.equippedBySlot?.[slot] === item.id;
                    const busy = cosmeticBusyId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-white/10 bg-black/30 p-3 flex flex-col justify-between gap-2.5"
                      >
                        <div>
                          <div className="font-bold text-white">{item.name}</div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-400">
                            {item.slot} · Cosmetic Only
                          </div>
                        </div>
                        {owned ? (
                          <ThemeButton
                            size="sm"
                            variant={equipped ? 'secondary' : 'primary'}
                            disabled={equipped || busy}
                            onClick={async () => {
                              setCosmeticBusyId(item.id);
                              try {
                                const res = await api.equipUnifiedCosmetic(slot, item.id);
                                if (res?.status === 'equipped') {
                                  const snap = unifiedServerSnap ?? loadUnifiedServerSnapshot(uid);
                                  if (snap) {
                                    const nextSnap = { ...snap, inventory: res.inventory };
                                    setUnifiedServerSnap(nextSnap);
                                    saveUnifiedServerSnapshot(uid, nextSnap);
                                  }
                                  showToast(`Equipped ${item.name}`, 'success');
                                } else {
                                  showToast('Sign in to equip server cosmetics.', 'info');
                                }
                              } finally {
                                setCosmeticBusyId(null);
                              }
                            }}
                          >
                            {equipped ? 'Equipped' : busy ? 'Equipping…' : 'Equip'}
                          </ThemeButton>
                        ) : (
                          <ThemeButton
                            size="sm"
                            variant="primary"
                            disabled={unifiedVm.coins < item.costCoins || busy}
                            onClick={async () => {
                              setCosmeticBusyId(item.id);
                              try {
                                const res = await api.purchaseUnifiedCosmetic(item.id);
                                if (!res) {
                                  showToast('Sign in to purchase from the Universal Coin Wallet.', 'info');
                                  return;
                                }
                                if (res.status === 'purchased' || res.status === 'already_owned') {
                                  const snap = unifiedServerSnap ?? loadUnifiedServerSnapshot(uid);
                                  if (snap) {
                                    const nextSnap: UnifiedServerHydrationSnapshot = {
                                      ...snap,
                                      wallet: {
                                        balance: res.wallet.balance,
                                        totalEarned: res.wallet.totalEarned,
                                        totalSpent: res.wallet.totalSpent,
                                        migratedLegacyCoins: res.wallet.migratedLegacyCoins,
                                        legacyCoinsMigrated: Boolean(res.wallet.legacyCoinsMigrated),
                                        ownedItemIds: res.wallet.ownedItemIds,
                                      },
                                      inventory: res.inventory,
                                    };
                                    setUnifiedServerSnap(nextSnap);
                                    saveUnifiedServerSnapshot(uid, nextSnap);
                                  }
                                  showToast(
                                    res.status === 'purchased'
                                      ? `Purchased ${item.name}!`
                                      : `${item.name} is already owned.`,
                                    'success'
                                  );
                                } else if (res.status === 'insufficient_funds') {
                                  showToast('Not enough Universal Coins.', 'error');
                                }
                              } finally {
                                setCosmeticBusyId(null);
                              }
                            }}
                          >
                            {busy ? 'Buying…' : `Buy (${item.costCoins})`}
                          </ThemeButton>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

            <div className={shopGridClass}>
              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-white">
                      {skin.currencyLabel} Relic Exchange
                    </h4>
                    <ThemeBadge tone={isSignedInHunter ? 'info' : 'neutral'}>
                      {isSignedInHunter
                        ? unifiedVm.walletHydrated
                          ? 'Server Wallet'
                          : 'Syncing…'
                        : 'Local / Offline'}
                    </ThemeBadge>
                  </div>
                  <span
                    className="rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums"
                    style={{
                      borderColor: `${world.palette.goldAccent}66`,
                      backgroundColor: `${world.palette.goldAccent}18`,
                      color: world.palette.goldAccent,
                    }}
                  >
                    {isSignedInHunter
                      ? unifiedVm.walletHydrated
                        ? `${unifiedVm.coins} ${skin.currencyLabel}`
                        : `— ${skin.currencyLabel}`
                      : `${hunter.coins} ${skin.currencyLabel}`}
                  </span>
                </div>
                <div className="space-y-2.5 text-xs">
                  {isSignedInHunter ? (
                    <>
                      {CANONICAL_RELIC_ITEMS.map((item) => {
                        const inv = unifiedServerSnap?.rpgState?.relicInventory ?? {};
                        const owned =
                          (inv[item.id] || 0) +
                          item.legacyAliases.reduce((s, a) => s + (inv[a] || 0), 0);
                        const displayName =
                          item.id === 'shadow_stone' ? skin.stoneLabel : item.displayName;
                        const costCoins = item.costCoins ?? 0;
                        const unavailable = item.purchasable === false;
                        const busy = cosmeticBusyId === `relic_${item.id}`;
                        return (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/30 p-3.5"
                          >
                            <div>
                              <div className="font-bold text-white">
                                {displayName}{' '}
                                <span className="font-normal text-slate-400 tabular-nums">
                                  (Owned: {owned})
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-slate-400">
                                {item.description}
                              </div>
                              {unavailable && item.unavailableReason && (
                                <div className="mt-1 text-[10px] font-semibold text-amber-300/90">
                                  {item.unavailableReason}
                                </div>
                              )}
                            </div>
                            <ThemeButton
                              size="sm"
                              variant="primary"
                              aria-label={
                                unavailable
                                  ? `${displayName} temporarily unavailable`
                                  : `Buy ${displayName} for ${costCoins} ${skin.currencyLabel}`
                              }
                              title={unavailable ? item.unavailableReason : undefined}
                              disabled={unavailable || !unifiedVm.walletHydrated || unifiedVm.coins < costCoins || busy}
                              onClick={async () => {
                                if (unavailable || cosmeticBusyId) return;
                                setCosmeticBusyId(`relic_${item.id}`);
                                try {
                                  const reqId = createOperationRequestId(`buy_${item.id}`);
                                  const res = await api.purchaseUnifiedRelicWithResult(item.id, reqId);
                                  if (!res.ok || !res.data) {
                                    showToast(
                                      res.statusCode === 401
                                        ? 'Sign in to purchase from the Universal Coin Wallet.'
                                        : res.error || 'Failed to purchase relic. Please retry.',
                                      'error'
                                    );
                                    return;
                                  }
                                  const payload = res.data;
                                  if (payload.status === 'purchased') {
                                    const snap = unifiedServerSnap ?? loadUnifiedServerSnapshot(uid);
                                    if (snap) {
                                      const nextSnap: UnifiedServerHydrationSnapshot = {
                                        ...snap,
                                        wallet: {
                                          ...snap.wallet,
                                          balance: payload.wallet.balance,
                                          totalEarned: payload.wallet.totalEarned,
                                          totalSpent: payload.wallet.totalSpent,
                                          migratedLegacyCoins: payload.wallet.migratedLegacyCoins,
                                          legacyCoinsMigrated: Boolean(payload.wallet.legacyCoinsMigrated),
                                          ownedItemIds: payload.wallet.ownedItemIds,
                                        },
                                        rpgState: payload.rpgState,
                                      };
                                      setUnifiedServerSnap(nextSnap);
                                      saveUnifiedServerSnapshot(uid, nextSnap);
                                    }
                                    triggerConfirmedBanner(
                                      `relic_${item.id}_${reqId}`,
                                      `${skin.systemTag} Acquisition Confirmed`,
                                      `Purchased ${displayName} using Universal Coin Wallet`
                                    );
                                    showToast(`Purchased ${displayName}!`, 'success');
                                  } else if (payload.status === 'insufficient_funds') {
                                    showToast('Not enough Universal Coins.', 'error');
                                  } else if (payload.status !== 'duplicate') {
                                    showToast('Relic purchase could not be completed.', 'info');
                                  }
                                } finally {
                                  setCosmeticBusyId(null);
                                }
                              }}
                            >
                              {busy ? 'Buying…' : `Buy (${costCoins})`}
                            </ThemeButton>
                          </div>
                        );
                      })}
                      {LEGACY_UNMAPPED_ITEMS.some(
                        (u) =>
                          u.sourceCatalog === 'SHOP_CATALOG' &&
                          (hunter.shopInventory[u.legacyId as ShopItemId] || 0) > 0
                      ) && (
                        <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200/90">
                          Legacy local shop items are preserved safely in offline archive pending mapping approval.
                        </div>
                      )}
                    </>
                  ) : (
                    (Object.keys(SHOP_CATALOG) as ShopItemId[]).map((id) => {
                      const item = SHOP_CATALOG[id];
                      const owned =
                        id === 'shadow_stone'
                          ? hunter.loot.shadow_stone || 0
                          : hunter.shopInventory[id] || 0;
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
                            aria-label={`Buy ${displayName} for ${item.priceCoins} ${skin.currencyLabel}`}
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
                    })
                  )}
                </div>
              </div>

              <div
                className={`${world.frameClassName} p-5 text-slate-100 space-y-3`}
                style={{ borderColor: world.palette.borderSubtle }}
              >
                <h4 className="text-sm font-bold text-white">Title Crest Gallery</h4>
                <div className="space-y-2.5 text-xs">
                  {titleEligibility.map((t) => {
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-3 rounded-xl border p-3.5"
                        style={{
                          borderColor: t.equipped
                            ? world.palette.borderActive
                            : 'rgba(255,255,255,0.1)',
                          backgroundColor: t.equipped
                            ? `${world.palette.primaryAccent}1E`
                            : 'rgba(0,0,0,0.28)',
                          opacity: t.unlocked ? 1 : 0.72,
                        }}
                      >
                        <div>
                          <div className="flex items-center gap-1.5 font-bold text-white">
                            {!t.unlocked && <Lock className="h-3.5 w-3.5 text-slate-400" />}
                            <span>[{t.label}]</span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-400">
                            {t.unlocked ? t.requirement : t.reason || t.requirement}
                          </div>
                        </div>
                        <ThemeButton
                          size="sm"
                          variant={t.equipped ? 'secondary' : 'primary'}
                          disabled={t.equipped || !t.unlocked}
                          aria-label={
                            t.equipped
                              ? `${t.label} currently equipped`
                              : t.unlocked
                              ? `Equip title ${t.label}`
                              : `${t.label} locked`
                          }
                          onClick={() => {
                            const res = unlockAndEquipTitle(uid, t.id, { resolvedMistakesCount });
                            setHunter(res.state);
                            if (res.ok) {
                              triggerConfirmedBanner(
                                `title_${t.id}_${res.state.updatedAt}`,
                                `${skin.systemTag} Title Equipped`,
                                `Active crest updated to [${t.label}]`
                              );
                              showToast(`Equipped title: [${t.label}]`, 'success');
                            } else {
                              showToast(res.reason || 'Title requirement not yet met.', 'error');
                            }
                          }}
                        >
                          {t.equipped ? 'Equipped' : t.unlocked ? 'Equip' : 'Locked'}
                        </ThemeButton>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            </div>
          )}

          {/* TAB 6: SUNDAY REPLAY */}
          {tab === 'replay' && (
            <div
              className={`${world.frameClassName} p-6 text-slate-100 space-y-5 ${
                isMinimal ? 'max-w-3xl mx-auto' : ''
              }`}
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
                  {replay && (
                    <p className="text-[11px] text-slate-400 font-mono">
                      Window: {replay.rangeStart} → {replay.rangeEnd} ({replay.timezone})
                    </p>
                  )}
                </div>
                <ThemeBadge tone="accent">Chapter {replaySlide + 1} / 5</ThemeBadge>
              </div>

              {replayError ? (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
                  {replayError}
                </div>
              ) : replay ? (
                <>
                  {(() => {
                    const netRupees = replay.netCashflowPaise / 100;
                    const netDisplay =
                      netRupees < 0
                        ? `-₹${Math.abs(netRupees).toFixed(0)}`
                        : `₹${netRupees.toFixed(0)}`;
                    const slides = [
                      {
                        title: 'Peak Focus Window',
                        value: replay.peakFocusHour,
                        sub:
                          replay.totalFocusMinutes > 0
                            ? `${replay.totalFocusMinutes} verified focus minutes (${replay.completedSessionCount} sessions)`
                            : 'Complete a focus session this week to populate your peak window',
                      },
                      {
                        title: 'Top Subject / Focus Area',
                        value: replay.topSubjectOrTask,
                        sub:
                          replay.totalFocusMinutes > 0
                            ? 'Highest time investment recorded this week'
                            : 'No subject hours recorded in this weekly window',
                      },
                      {
                        title: 'Net Cashflow',
                        value: netDisplay,
                        sub: `Income ₹${(replay.incomeTotalPaise / 100).toFixed(0)} minus Expenses ₹${(replay.expenseTotalPaise / 100).toFixed(0)}`,
                      },
                      {
                        title: 'Mistakes Resolved',
                        value: `${replay.mistakesResolvedCount} Resolved`,
                        sub: 'Resolved within this Monday–Sunday window',
                      },
                      {
                        title: `${skin.name} Standing`,
                        value: `${unifiedVm.rankLabel} (${unifiedVm.rankTierId}-Tier)`,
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
                    <div className="flex items-center gap-2" role="group" aria-label="Chronicle Chapters">
                      {[0, 1, 2, 3, 4].map((idx) => (
                        <button
                          key={idx}
                          type="button"
                          aria-label={`Go to chapter ${idx + 1}`}
                          aria-pressed={replaySlide === idx}
                          onClick={() => setReplaySlide(idx)}
                          className="cursor-pointer h-2.5 rounded-full transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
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
