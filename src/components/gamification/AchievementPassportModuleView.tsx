import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Eye, Lock, Palette, RotateCcw, Shield, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { api } from '../../lib/api.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  getTitleEligibility,
  loadHunterState,
} from '../../features/gamification/hunterSystemEngine.ts';
import {
  getThemeSkin,
  loadGameModeSettings,
  type GameThemeId,
} from '../../features/gamification/gameMode/gameModeStore.ts';
import {
  loadUnifiedServerSnapshot,
  saveUnifiedServerSnapshot,
  UNIFIED_RPG_UPDATED_EVENT,
} from '../../features/gamification/unified/unifiedRpgStore.ts';
import { getUnifiedRpgViewModel } from '../../features/gamification/unified/unifiedRpgViewModel.ts';
import { resolveUnifiedStageArtwork } from '../../features/gamification/unified/unifiedSystemsEngine.ts';
import { resolveWorldPresentation } from '../../features/gamification/worlds/worldRegistry.ts';
import {
  DEFAULT_PASSPORT_VISIBILITY,
  type PassportVisibility,
  type PublicPersonalRecord,
} from '../../features/achievement-passport/types.ts';
import { resolveRankArtworkEntry } from './passport/artwork/RankArtworkManifest.ts';
import { RankArtworkFrame } from './passport/artwork/RankArtworkFrame.tsx';
import {
  buildPublicPassportProjection,
  type PassportSourceInput,
} from '../../features/achievement-passport/publicProjection.ts';
import { computeVerifiedPassportMetrics } from '../../features/achievement-passport/passportMetrics.ts';
import { AchievementPassportQrCard } from './AchievementPassportQrCard.tsx';
import { AmbientParticleLayer } from './passport/AmbientParticleLayer.tsx';
import { IdentityRevealPanel } from './passport/IdentityRevealPanel.tsx';
import { usePassportMotion, PASSPORT_EASE } from './passport/passportMotion.ts';

const THEME_OPTIONS: Array<{ id: GameThemeId; label: string; tag: string }> = [
  { id: 'solo_leveling', label: 'Solo Leveling', tag: 'Monarch Void' },
  { id: 'jujutsu_kaisen', label: 'Jujutsu Kaisen', tag: 'Cursed Domain' },
  { id: 'soulsborne', label: 'Soulsborne', tag: 'Sanctuary Grace' },
  { id: 'cyberpunk', label: 'Cyberpunk Netrunner', tag: 'Netrunner Grid' },
  { id: 'minimal_rpg', label: 'Minimal RPG', tag: 'Quiet Observatory' },
];

const NEVER_INCLUDED_ITEMS = [
  'Email address & Firebase UID',
  'Finance balances, bills & transactions',
  'Tasks text, calendar events & notes',
  'Personal Diary, Mistake Memory & Personal Memory OS',
];

export const AchievementPassportModuleView: React.FC = () => {
  const { user, firebaseUser, isAuthenticated, settings, showToast, setCurrentTab } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const timezone = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(timezone), [timezone]);
  const osReducedMotion = Boolean(useReducedMotion());
  const passportMotion = usePassportMotion();
  const reducedMotion = osReducedMotion || passportMotion.reducedMotion;

  const gameMode = useMemo(() => loadGameModeSettings(uid), [uid]);
  const hunter = useMemo(() => loadHunterState(uid, todayStr), [uid, todayStr]);
  const [unifiedServerSnap, setUnifiedServerSnap] = useState<
    ReturnType<typeof loadUnifiedServerSnapshot>
  >(() => loadUnifiedServerSnapshot(uid));
  const [unifiedVerified, setUnifiedVerified] = useState(false);
  const [unifiedSyncError, setUnifiedSyncError] = useState<string | null>(null);
  const [unifiedRetrySeq, setUnifiedRetrySeq] = useState(0);

  // Hydrate server-authoritative Unified RPG profile once per signed-in UID (zero polling/listeners)
  useEffect(() => {
    let cancelled = false;
    setUnifiedServerSnap(loadUnifiedServerSnapshot(uid));
    setUnifiedVerified(false);
    setUnifiedSyncError(null);

    if (firebaseUser?.uid && firebaseUser.uid === uid) {
      void api
        .getUnifiedRpgProfile()
        .then((prof) => {
          if (cancelled) return;
          if (!prof || prof.ownerUid !== firebaseUser.uid) {
            setUnifiedSyncError('Server profile unavailable or owner UID mismatch.');
            return;
          }
          setUnifiedServerSnap(prof);
          saveUnifiedServerSnapshot(firebaseUser.uid, prof);
          setUnifiedVerified(true);
          setUnifiedSyncError(null);
        })
        .catch((err) => {
          if (cancelled) return;
          setUnifiedVerified(false);
          setUnifiedSyncError(
            err instanceof Error ? err.message : 'Unable to sync server Passport metrics.'
          );
        });
    }

    const onUnifiedUpdate = () => {
      setUnifiedServerSnap(loadUnifiedServerSnapshot(uid));
    };
    window.addEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnifiedUpdate);
    return () => {
      cancelled = true;
      window.removeEventListener(UNIFIED_RPG_UPDATED_EVENT, onUnifiedUpdate);
    };
  }, [uid, firebaseUser?.uid, unifiedRetrySeq]);

  const [themeOverride, setThemeOverride] = useState<GameThemeId>(
    () => gameMode.activeTheme || 'solo_leveling'
  );
  useEffect(() => {
    setThemeOverride(gameMode.activeTheme || 'solo_leveling');
  }, [uid, gameMode.activeTheme]);
  const [liveVisibility, setLiveVisibility] = useState<PassportVisibility>(
    DEFAULT_PASSPORT_VISIBILITY
  );

  const handleVisibilityChange = useCallback((next: PassportVisibility) => {
    setLiveVisibility(next);
  }, []);

  const skin = useMemo(() => getThemeSkin(themeOverride), [themeOverride]);
  const world = useMemo(() => resolveWorldPresentation(themeOverride), [themeOverride]);

  // Canonical Unified 21-stage Rank / Level / XP view model
  const unifiedVm = useMemo(
    () =>
      getUnifiedRpgViewModel({
        uid,
        worldId: themeOverride,
        hunterState: hunter,
        serverSnapshot: unifiedServerSnap,
        serverSnapshotVerified: unifiedVerified,
      }),
    [uid, themeOverride, hunter, unifiedServerSnap, unifiedVerified]
  );

  const unifiedArtwork = useMemo(
    () => resolveUnifiedStageArtwork(themeOverride, unifiedVm.rankStageId),
    [themeOverride, unifiedVm.rankStageId]
  );
  const unifiedNextArtwork = useMemo(
    () =>
      unifiedVm.nextStage
        ? resolveUnifiedStageArtwork(themeOverride, unifiedVm.nextStage.stageId)
        : null,
    [themeOverride, unifiedVm.nextStage]
  );

  const resolvedMistakesCount = useMemo(() => {
    void uid;
    const cachedMistakes = clientDataCache.getStudyMistakes();
    if (!Array.isArray(cachedMistakes)) return 0;
    return cachedMistakes.filter((m) => !m.deletedAt && Boolean(m.resolved)).length;
  }, [uid]);

  const titleEligibility = useMemo(
    () => getTitleEligibility(hunter, { resolvedMistakesCount }),
    [hunter, resolvedMistakesCount]
  );

  // Uses only already-cached application records — zero extra Firestore reads on mount.
  const verifiedMetrics = useMemo(
    () =>
      computeVerifiedPassportMetrics({
        hunter,
        cachedFocusSessions: clientDataCache.getFocusSessions(),
        cachedStudyTopics: clientDataCache.getStudyTopics(),
        cachedHabits: clientDataCache.getHabits(),
        timezone,
        todayStr,
      }),
    [hunter, timezone, todayStr]
  );

  const passportSource: PassportSourceInput = useMemo(() => {
    const clearedDungeons = hunter.dungeons.filter((d) => d.status === 'cleared');
    const unlockedBadges = titleEligibility
      .filter((t) => t.unlocked)
      .map((t) => ({
        id: `title_${t.id}`,
        title: t.label,
        description: t.requirement,
        rarity: t.rarity,
        unlocked: true,
        ...(t.unlockedAt ? { unlockedAtMonth: t.unlockedAt.slice(0, 7) } : {}),
      }));
    const gateMilestones = clearedDungeons.slice(0, 20).map((d) => ({
      id: `gate_${d.id}`,
      title: d.title,
      ...(d.clearedAt ? { occurredAtMonth: d.clearedAt.slice(0, 7) } : {}),
      publishable: true,
    }));

    const academicMilestones = (hunter.academic?.unlockedMilestones || [])
      .slice(0, 20)
      .map((m) => ({
        id: m.id,
        title: m.title,
        ...(m.unlockedAt ? { occurredAtMonth: m.unlockedAt.slice(0, 7) } : {}),
        publishable: true,
      }));

    const useServerStats = unifiedVm.sourceAuthority === 'server_unified_rpg';
    const effectiveTopicsCount = useServerStats
      ? unifiedVm.academic.topicsMastered
      : verifiedMetrics.completedStudyTopicsCount;
    const effectiveFocusSessions = useServerStats
      ? unifiedVm.combat.verifiedFocusSessions
      : verifiedMetrics.totalFocusSessions;
    const effectiveFocusMinutes = useServerStats
      ? unifiedVm.combat.verifiedFocusMinutes
      : verifiedMetrics.totalFocusMinutes;

    const personalRecords: PublicPersonalRecord[] = [];
    if (verifiedMetrics.bestStreakDays !== undefined && verifiedMetrics.bestStreakDays > 0) {
      personalRecords.push({
        id: 'rec_best_streak',
        label: 'Best Streak',
        valueText: `${verifiedMetrics.bestStreakDays} days`,
        description: 'Longest verified active habit streak',
        category: 'consistency',
      });
    }
    if (effectiveTopicsCount !== undefined && effectiveTopicsCount > 0) {
      personalRecords.push({
        id: 'rec_study_topics',
        label: 'Topics Mastered',
        valueText: effectiveTopicsCount.toLocaleString(),
        description: 'Verified Study OS syllabus topics mastered',
        category: 'academic',
      });
    }
    if (effectiveFocusMinutes !== undefined && effectiveFocusMinutes > 0) {
      personalRecords.push({
        id: 'rec_focus_minutes',
        label: 'Verified Focus Time',
        valueText: `${effectiveFocusMinutes.toLocaleString()} min`,
        description: 'Total verified focus minutes logged',
        category: 'focus',
      });
    }
    if (clearedDungeons.length > 0) {
      personalRecords.push({
        id: 'rec_gates_cleared',
        label: 'Gates Cleared',
        valueText: clearedDungeons.length.toLocaleString(),
        description: 'Total completed Hunter dungeon portals',
        category: 'hunter',
      });
    }

    return {
      displayName: user?.name || firebaseUser?.displayName || 'FocusFlow Hunter',
      avatarUrl: firebaseUser?.photoURL ?? null,
      themeId: themeOverride,
      rankId: unifiedArtwork.artworkRankId,
      rankCode: unifiedVm.rankLabel,
      rankTitle: `${unifiedVm.rankTierId}-Tier · Stage ${unifiedVm.rankStageOrder}/21`,
      equippedTitle: hunter.equippedTitle || undefined,
      ...(unifiedVm.nextStage && unifiedNextArtwork
        ? {
            nextRankId: unifiedNextArtwork.artworkRankId,
            nextRankCode: unifiedVm.nextStage.label,
            nextRankTitle: unifiedVm.nextStage.requirementSummary,
            nextRankRequirementPomodoros: 100,
            currentRankBasePomodoros: 0,
            rankProgressPomodoros: unifiedVm.rankPromotionPercent,
          }
        : {}),
      rankHistory: [],
      level: unifiedVm.overallLevel,
      xp: unifiedVm.currentLevelXp,
      xpToNextLevel: unifiedVm.levelXpRequired,
      totalFocusSessions: effectiveFocusSessions,
      totalFocusMinutes: effectiveFocusMinutes,
      completedQuestsCount: verifiedMetrics.completedQuestsCount,
      todayVerifiedPomodoros: verifiedMetrics.todayVerifiedPomodoros,
      clearedDungeonsCount: clearedDungeons.length,
      completedStudyTopicsCount: effectiveTopicsCount,
      completedRevisionsCount: unifiedVm.academic.revisionsCompleted,
      completedGoalsCount: unifiedVm.academic.goalsCompleted,
      verifiedStudySessionsCount: unifiedVm.academic.studySessionsCompleted,
      studyRpgLevel: unifiedVm.overallLevel,
      academicMilestones,
      habitConsistencyPct: verifiedMetrics.habitConsistencyPct,
      bestStreakDays: verifiedMetrics.bestStreakDays,
      personalRecords,
      achievements: unlockedBadges,
      timeline: gateMilestones,
    };
  }, [
    hunter,
    titleEligibility,
    verifiedMetrics,
    user?.name,
    firebaseUser?.displayName,
    firebaseUser?.photoURL,
    themeOverride,
    unifiedVm,
    unifiedArtwork,
    unifiedNextArtwork,
  ]);

  const { previewSnapshot, previewError } = useMemo(() => {
    try {
      return {
        previewSnapshot: buildPublicPassportProjection(
          passportSource,
          liveVisibility,
          new Date().toISOString(),
          'owner-published'
        ),
        previewError: null as string | null,
      };
    } catch (err) {
      return {
        previewSnapshot: null,
        previewError:
          err instanceof Error
            ? err.message
            : 'Passport snapshot exceeded size limit. Hide a section to continue.',
      };
    }
  }, [passportSource, liveVisibility]);

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 12 }}
      animate={reducedMotion ? undefined : { opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0.01 } : { duration: 0.32, ease: PASSPORT_EASE }}
      className="relative overflow-hidden rounded-[2rem] border p-4 sm:p-6 lg:p-8 text-white space-y-6 shadow-2xl"
      style={{
        backgroundColor: world.palette.voidBg,
        borderColor: world.palette.borderActive,
      }}
    >
      {/* Atmospheric Chamber Environment */}
      <AmbientParticleLayer
        world={world}
        reducedMotion={reducedMotion}
        density="compact"
        showWorldArtwork={false}
      />

      {/* Cinematic PASSPORT FORGE Hero Header */}
      <header
        className="relative z-10 overflow-hidden rounded-3xl border p-5 sm:p-7 backdrop-blur-2xl"
        style={{
          background: world.palette.surfaceGlass,
          borderColor: world.palette.borderSubtle,
          boxShadow: `0 18px 46px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.1)`,
        }}
      >
        {world.heroAsset?.src && (
          <img
            src={world.heroAsset.src}
            alt=""
            aria-hidden="true"
            loading={world.heroAsset.loading}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-28"
            style={{ objectPosition: world.heroAsset.focalPoint }}
          />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{ backgroundImage: world.palette.scrimGradient }}
        />

        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4 sm:gap-5 min-w-0">
            <RankArtworkFrame
              entry={resolveRankArtworkEntry(themeOverride, unifiedArtwork.artworkRankId)}
              world={world}
              displayLabel={unifiedVm.rankLabel}
              size="md"
              reducedMotion={reducedMotion}
            />
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="font-mono text-[10px] font-bold uppercase tracking-[0.26em]"
                  style={{ color: world.palette.primaryAccent }}
                >
                  FOCUSFLOW // HUNTER IDENTITY PROTOCOL
                </span>
                <span
                  className="rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold text-white whitespace-nowrap shrink-0"
                  style={{
                    borderColor: world.palette.borderActive,
                    backgroundColor: `${world.palette.primaryAccent}24`,
                  }}
                >
                  {unifiedVm.rankLabel} · Stage {unifiedVm.rankStageOrder}/21
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                    unifiedVerified
                      ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
                      : unifiedSyncError
                        ? 'border-amber-400/35 bg-amber-500/15 text-amber-200'
                        : 'border-white/15 bg-white/10 text-slate-200'
                  }`}
                >
                  {unifiedVerified
                    ? 'Server Synced'
                    : unifiedSyncError
                      ? 'Sync Failed · Cached'
                      : 'Local / Cached'}
                </span>
                {unifiedSyncError && (
                  <button
                    type="button"
                    onClick={() => setUnifiedRetrySeq((n) => n + 1)}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-amber-100 hover:bg-amber-500/25"
                  >
                    <RotateCcw className="h-2.5 w-2.5" /> Retry Sync
                  </button>
                )}
                {!gameMode.gameModeEnabled && (
                  <span className="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-slate-300">
                    Game Mode OFF Compatible
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                PASSPORT FORGE
              </h1>
              <p className="text-xs sm:text-sm text-slate-300">
                Create Your Public Hunter Identity — curate allowlisted metrics, select your Hunter
                World aesthetic, and mint a read-only QR identity portal.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <label className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-xs text-slate-200 backdrop-blur-md">
              <Palette className="h-3.5 w-3.5 shrink-0" style={{ color: world.palette.primaryAccent }} />
              <span className="text-slate-400">World:</span>
              <select
                value={themeOverride}
                onChange={(e) => setThemeOverride(e.target.value as GameThemeId)}
                aria-label="Passport Theme Override"
                className="bg-transparent font-semibold text-white focus:outline-none cursor-pointer"
              >
                {THEME_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id} className="bg-slate-950 text-white">
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {gameMode.gameModeEnabled && (
              <button
                type="button"
                onClick={() => setCurrentTab('hunter_system')}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/5 px-3.5 py-2 text-xs font-semibold text-slate-100 hover:bg-white/12 transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5" style={{ color: world.palette.primaryAccent }} />
                Hunter System
              </button>
            )}
          </div>
        </div>

        {/* Interactive Hunter World Aesthetic Ribbon */}
        <div className="relative z-10 mt-5 flex overflow-x-auto gap-1.5 pb-1 pr-6 xl:pr-0 scroll-px-3 no-scrollbar">
          {THEME_OPTIONS.map((opt) => {
            const w = resolveWorldPresentation(opt.id);
            const selected = opt.id === themeOverride;
            return (
              <button
                key={opt.id}
                type="button"
                title={opt.label}
                onClick={() => setThemeOverride(opt.id)}
                className="cursor-pointer shrink-0 flex-1 min-w-fit rounded-xl border px-2 py-1.5 xl:px-2.5 xl:py-2 text-left transition-all"
                style={{
                  borderColor: selected ? w.palette.borderActive : 'rgba(255,255,255,0.1)',
                  backgroundColor: selected ? `${w.palette.primaryAccent}1c` : 'rgba(0,0,0,0.32)',
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="whitespace-nowrap text-[10px] xl:text-[11px] font-bold text-white">{opt.label}</span>
                  <span
                    className="h-2 w-2 xl:h-2.5 xl:w-2.5 rounded-full shrink-0"
                    style={{
                      backgroundColor: w.palette.primaryAccent,
                      boxShadow: selected ? `0 0 10px ${w.palette.primaryAccent}` : 'none',
                    }}
                  />
                </div>
                <span className="block whitespace-nowrap font-mono text-[8px] xl:text-[9px] uppercase tracking-wider text-slate-400">
                  {opt.tag}
                </span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Command Stage: Left = QR Chamber & Controls, Right = Live Identity Portal Preview */}
      <div className="relative z-10 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.06fr)_minmax(0,1fr)] items-start">
        <div className="min-w-0">
          <AchievementPassportQrCard
            uid={uid}
            isAuthenticated={isAuthenticated}
            source={passportSource}
            themeId={themeOverride}
            onNotify={showToast}
            onVisibilityChange={handleVisibilityChange}
          />
        </div>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 font-mono text-xs font-bold uppercase tracking-[0.2em] text-slate-200">
              <Eye className="h-4 w-4" style={{ color: world.palette.primaryAccent }} />
              <span>Live Public Identity Portal Preview</span>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
              <Shield className="h-3 w-3" />
              Owner-published FocusFlow snapshot
            </span>
          </div>

          <section
            aria-label="Live Public Passport Preview"
            className="relative overflow-hidden rounded-3xl border p-4 sm:p-5 shadow-2xl"
            style={{
              backgroundColor: world.palette.voidBg,
              borderColor: world.palette.borderSubtle,
            }}
          >
            <AmbientParticleLayer
              world={world}
              reducedMotion={reducedMotion}
              density="compact"
              showWorldArtwork={false}
            />

            <div className="relative z-10">
              {previewSnapshot ? (
                <IdentityRevealPanel
                  snapshot={previewSnapshot}
                  reducedMotion={reducedMotion}
                  allow3DTilt={false}
                  compact
                  showUnavailableMetricsNotice
                  renderAvatar={(avatarUrl, displayName) => (
                    <div
                      className="relative shrink-0 rounded-2xl p-[2px]"
                      style={{
                        background: `linear-gradient(135deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                      }}
                    >
                      <img
                        src={avatarUrl}
                        alt={`${displayName || 'FocusFlow hunter'} preview avatar`}
                        width={52}
                        height={52}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-[14px] bg-slate-950 object-cover"
                      />
                    </div>
                  )}
                />
              ) : (
                <div
                  role="alert"
                  className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-4 text-xs text-amber-100"
                >
                  {previewError || 'Preview unavailable — snapshot exceeded the 25 KB public limit.'}
                </div>
              )}
            </div>

            {previewSnapshot?.themeId && (
              <p className="relative z-10 mt-3 text-right font-mono text-[10px] uppercase tracking-widest text-slate-400">
                World Theme: {skin.name}
              </p>
            )}
          </section>

          {/* Privacy Guarantee Shield */}
          <div className="rounded-2xl border border-emerald-400/25 bg-emerald-500/[0.06] p-4 text-xs backdrop-blur-md space-y-2">
            <div className="flex items-center gap-2 font-semibold text-emerald-300">
              <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Zero Private Exposure Guarantee</span>
            </div>
            <ul className="grid grid-cols-1 gap-1.5 text-[11px] text-slate-300 sm:grid-cols-2">
              {NEVER_INCLUDED_ITEMS.map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
