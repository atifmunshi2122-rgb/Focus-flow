import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  Calendar,
  CheckCircle2,
  Filter,
  Grid,
  History,
  Layers,
  Lock,
  Plus,
  Sparkles,
  Star,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useApp } from '../../../context/AppContext.tsx';
import { getTodayKey, type HomeWorkoutStore } from '../../../lib/homeWorkoutEngine.ts';
import { loadSportsStore } from '../../../lib/fitness/sportsActivityEngine.ts';
import { loadMobilityStore } from '../../../lib/fitness/mobilityEngine.ts';
import {
  STAMP_CATALOG,
  buildPrivacySafePassportExport,
  evaluateActivityStampUnlocks,
  getPassportCollection,
  getPassportCompletionPercentage,
  getRarityDistribution,
  getStampProgress,
  getUnlockedStamps,
  mapSportToStampCategory,
  savePassportCollection,
  toggleFavouriteStamp,
} from '../../../lib/fitnessPassportEngine.ts';
import type {
  ActivityStamp,
  ActivityStampDefinition,
  PassportActivityEntry,
  PassportCollection,
  StampCategory,
  StampRarity,
} from '../../../types/fitnessPassport.ts';
import { PassportStampSvg } from './PassportStampSvg.tsx';
import { PassportCoverHero } from './PassportCoverHero.tsx';
import { CategoryMotifIcon, resolveStampArtwork } from './stampArtworks.tsx';
import {
  CATEGORY_ORDER,
  CATEGORY_VISUAL_SYSTEM,
  formatPassportDate,
  RARITY_VISUAL_SYSTEM,
} from './passportTheme.ts';
import {
  ThemeBadge,
  ThemeButton,
  ThemeCard,
  ThemeInput,
  ThemeModal,
} from '../../ui/ThemePrimitives.tsx';
import {
  AnimatedProgressBar,
  useMotionPreferences,
} from '../../ui/MotionPrimitives.tsx';

interface FitnessPassportViewProps {
  uid: string;
  ownerName: string;
  workoutStore: HomeWorkoutStore;
}

export const FitnessPassportView: React.FC<FitnessPassportViewProps> = ({
  uid,
  ownerName,
  workoutStore,
}) => {
  const { showToast } = useApp();
  const { isDisabled: reducedMotion } = useMotionPreferences();

  const [collection, setCollection] = useState<PassportCollection>(() => getPassportCollection(uid));
  const [viewMode, setViewMode] = useState<'stamps' | 'journey'>('stamps');
  const [layoutMode, setLayoutMode] = useState<'categories' | 'grid'>('categories');
  const [categoryFilter, setCategoryFilter] = useState<'all' | StampCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [rarityFilter, setRarityFilter] = useState<'all' | StampRarity>('all');
  const [selectedDef, setSelectedDef] = useState<ActivityStampDefinition | null>(null);
  const [recentlyUnlockedIds, setRecentlyUnlockedIds] = useState<string[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  // Custom activity logger state
  const [customTitle, setCustomTitle] = useState('');
  const [customCat, setCustomCat] = useState<StampCategory>('walking');
  const [customDuration, setCustomDuration] = useState('30');
  const [customDate, setCustomDate] = useState(getTodayKey());

  // Account switching safety
  useEffect(() => {
    setCollection(getPassportCollection(uid));
    setRecentlyUnlockedIds([]);
  }, [uid]);

  const syncFromRecordedActivities = (showMessage = true) => {
    if (showMessage) setIsSyncing(true);
    const sports = loadSportsStore(uid);
    const mobility = loadMobilityStore(uid);

    const entries: PassportActivityEntry[] = [
      ...workoutStore.sessions.map((s) => ({
        id: `hw_${s.id}`,
        title: s.title,
        category: 'home_workout' as const,
        dateKey: s.dateKey,
        durationMinutes: s.durationMin,
        source: 'home_workout' as const,
        recordedAt: s.completedAt,
      })),
      ...sports.sessions.map((s) => ({
        id: `sp_${s.id}`,
        title: s.activityName,
        category: mapSportToStampCategory(s.sport),
        sportId: s.sport,
        dateKey: s.dateKey,
        durationMinutes: s.durationMinutes,
        source: 'sports_session' as const,
        recordedAt: s.createdAt,
      })),
      ...mobility.history.map((m) => ({
        id: `mob_${m.id}`,
        title: m.title,
        category: 'movement' as const,
        dateKey: m.dateKey,
        durationMinutes: Math.max(1, Math.round(m.durationSec / 60)),
        source: 'mobility_session' as const,
        recordedAt: m.completedAt,
      })),
      ...collection.customActivityEntries,
    ];

    const res = evaluateActivityStampUnlocks(
      collection,
      entries,
      workoutStore.customRoutines.length
    );
    setCollection(res.collection);
    savePassportCollection(uid, res.collection);

    if (res.newlyUnlocked.length > 0) {
      setRecentlyUnlockedIds((prev) =>
        Array.from(new Set([...res.newlyUnlocked.map((s) => s.stampId), ...prev]))
      );
    }

    if (showMessage) {
      setTimeout(() => setIsSyncing(false), 320);
      if (res.newlyUnlocked.length > 0) {
        showToast(
          `Unlocked ${res.newlyUnlocked.length} new stamp${res.newlyUnlocked.length === 1 ? '' : 's'}: ${res.newlyUnlocked[0].title}!`,
          'success'
        );
      } else {
        showToast('Passport synced — all eligible stamps are up to date', 'info');
      }
    }
  };

  // Auto-evaluate deterministically on mount / workout updates
  useEffect(() => {
    syncFromRecordedActivities(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, workoutStore.sessions.length, workoutStore.customRoutines.length]);

  const unlockedList = useMemo(() => getUnlockedStamps(collection), [collection]);
  const completionPct = useMemo(() => getPassportCompletionPercentage(collection), [collection]);
  const rarityDist = useMemo(() => getRarityDistribution(collection), [collection]);
  const latestStamp = unlockedList[0] || null;

  const visibleCatalog = useMemo(() => {
    return STAMP_CATALOG.filter((def) => {
      const isUnlocked = Boolean(collection.unlockedStamps[def.stampId]);
      if (categoryFilter !== 'all' && def.category !== categoryFilter) return false;
      if (statusFilter === 'unlocked' && !isUnlocked) return false;
      if (statusFilter === 'locked' && isUnlocked) return false;
      if (rarityFilter !== 'all' && def.rarity !== rarityFilter) return false;
      return true;
    });
  }, [collection, categoryFilter, statusFilter, rarityFilter]);

  const groupedByCategory = useMemo(() => {
    const groups: Array<{
      category: StampCategory;
      stamps: ActivityStampDefinition[];
      unlockedCount: number;
      totalInCatalog: number;
    }> = [];

    for (const cat of CATEGORY_ORDER) {
      const matching = visibleCatalog.filter((d) => d.category === cat);
      if (matching.length === 0) continue;
      const allInCat = STAMP_CATALOG.filter((d) => d.category === cat);
      const unlockedInCat = allInCat.filter((d) => Boolean(collection.unlockedStamps[d.stampId])).length;
      groups.push({
        category: cat,
        stamps: matching,
        unlockedCount: unlockedInCat,
        totalInCatalog: allInCat.length,
      });
    }
    return groups;
  }, [visibleCatalog, collection]);

  const handleLogCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const title = customTitle.trim();
    if (!title) {
      showToast('Enter an activity title', 'error');
      return;
    }
    const sportId =
      customCat === 'walking'
        ? 'walking'
        : customCat === 'running'
        ? 'running'
        : customCat === 'cycling'
        ? 'cycling'
        : customCat === 'water_sports'
        ? 'swimming'
        : undefined;

    const entry: PassportActivityEntry = {
      id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      category: customCat,
      sportId,
      dateKey: customDate || getTodayKey(),
      durationMinutes: Math.max(1, Number(customDuration) || 20),
      source: 'custom_activity',
      recordedAt: new Date().toISOString(),
    };

    const nextBase: PassportCollection = {
      ...collection,
      customActivityEntries: [entry, ...collection.customActivityEntries],
    };
    const res = evaluateActivityStampUnlocks(nextBase, [entry], workoutStore.customRoutines.length);
    setCollection(res.collection);
    savePassportCollection(uid, res.collection);
    setCustomTitle('');
    if (res.newlyUnlocked.length > 0) {
      setRecentlyUnlockedIds((prev) =>
        Array.from(new Set([...res.newlyUnlocked.map((s) => s.stampId), ...prev]))
      );
    }
    showToast(
      res.newlyUnlocked.length > 0
        ? `Logged "${title}" & unlocked ${res.newlyUnlocked.length} new stamp!`
        : `Logged "${title}" to your Activity Journey`,
      'success'
    );
  };

  const handleExportJson = () => {
    const payload = buildPrivacySafePassportExport(collection, ownerName);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `focusflow-fitness-passport-${getTodayKey()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Privacy-safe Fitness Passport exported (no user ID or private notes)', 'success');
  };

  const favouriteStamps: ActivityStamp[] = collection.favouriteStampIds
    .map((id) => collection.unlockedStamps[id])
    .filter(Boolean);

  const hasActiveFilters =
    categoryFilter !== 'all' || statusFilter !== 'all' || rarityFilter !== 'all';

  const renderStampCard = (def: ActivityStampDefinition) => {
    const unlocked = collection.unlockedStamps[def.stampId];
    const isUnlocked = Boolean(unlocked);
    const isFav = collection.favouriteStampIds.includes(def.stampId);
    const isFresh = recentlyUnlockedIds.includes(def.stampId);
    const progress = getStampProgress(
      def,
      collection.activityHistory,
      unlockedList.length,
      workoutStore.customRoutines.length
    );
    const progressPct = Math.min(100, Math.round((Math.min(progress, def.targetCount) / Math.max(1, def.targetCount)) * 100));
    const rTheme = RARITY_VISUAL_SYSTEM[def.rarity];
    const cTheme = CATEGORY_VISUAL_SYSTEM[def.category];

    return (
      <motion.button
        key={def.stampId}
        type="button"
        onClick={() => setSelectedDef(def)}
        initial={isFresh && !reducedMotion ? { scale: 0.92, opacity: 0.5 } : false}
        animate={{ scale: 1, opacity: 1 }}
        whileHover={reducedMotion ? undefined : { y: -3 }}
        whileTap={reducedMotion ? undefined : { scale: 0.985 }}
        transition={{ duration: 0.2 }}
        className={`group relative overflow-hidden rounded-2xl border p-3.5 sm:p-4 text-center flex flex-col items-center justify-between gap-2.5 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-400/60 ${
          isUnlocked
            ? 'bg-[var(--ff-surface-card)] shadow-sm'
            : 'bg-[var(--ff-surface-muted)]/35 border-[var(--ff-border-color)] hover:border-[var(--ff-border-strong)]'
        }`}
        style={
          isUnlocked
            ? {
                borderColor: rTheme.badgeBorder,
                boxShadow: `0 10px 26px -18px ${rTheme.glowRgba}`,
              }
            : undefined
        }
      >
        {/* Subtle rarity top accent hairline */}
        {isUnlocked && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-4 top-0 h-[2px] rounded-full opacity-80"
            style={{
              background: `linear-gradient(90deg, transparent, ${rTheme.ringPrimary}, transparent)`,
            }}
          />
        )}

        {/* Top Corner Indicators: Category dot & Favorite / New badge */}
        <div className="w-full flex items-center justify-between gap-1 text-[10px]">
          <span
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-medium"
            style={{
              backgroundColor: isUnlocked ? cTheme.accentSoft : 'transparent',
              color: isUnlocked ? cTheme.accent : 'var(--ff-text-muted)',
            }}
          >
            <CategoryMotifIcon
              category={def.category}
              color={isUnlocked ? cTheme.accent : 'currentColor'}
              size={11}
            />
            <span className="truncate max-w-[72px]">{cTheme.shortLabel}</span>
          </span>

          <div className="flex items-center gap-1 shrink-0">
            {isFresh && isUnlocked && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-400 font-bold tracking-wider uppercase text-[9px]">
                <Sparkles className="w-2.5 h-2.5" />
                New
              </span>
            )}
            {isFav && (
              <span
                title="Pinned to Favourite Showcase"
                className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-400/15 text-amber-400"
              >
                <Star className="w-3 h-3 fill-current" />
              </span>
            )}
          </div>
        </div>

        {/* Medallion Illustration */}
        <div className="relative py-1">
          {isUnlocked && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-2 rounded-full blur-xl opacity-0 group-hover:opacity-60 transition-opacity duration-300"
              style={{ background: rTheme.glowRgba }}
            />
          )}
          <PassportStampSvg
            stampId={def.stampId}
            iconKey={def.iconKey}
            category={def.category}
            rarity={def.rarity}
            unlocked={isUnlocked}
            size={92}
            title={def.title}
            className="relative group-hover:scale-[1.04]"
          />
        </div>

        {/* Title & Rarity Pill */}
        <div className="w-full space-y-1.5">
          <div className="text-xs sm:text-[13px] font-bold text-[var(--ff-text-primary)] leading-snug line-clamp-1">
            {def.title}
          </div>

          <div className="flex items-center justify-center">
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-[0.08em] border"
              style={
                isUnlocked
                  ? {
                      backgroundColor: rTheme.badgeBg,
                      borderColor: rTheme.badgeBorder,
                      color: rTheme.badgeText,
                    }
                  : {
                      backgroundColor: 'rgba(100, 116, 139, 0.1)',
                      borderColor: 'rgba(100, 116, 139, 0.25)',
                      color: 'var(--ff-text-muted)',
                    }
              }
            >
              {rTheme.label}
            </span>
          </div>
        </div>

        {/* Footer Status: Unlock Date or Progress Track */}
        <div className="w-full pt-1">
          {isUnlocked && unlocked?.unlockedAt ? (
            <div className="inline-flex items-center justify-center gap-1 text-[10px] font-mono text-emerald-600 dark:text-emerald-300">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>{formatPassportDate(unlocked.unlockedAt)}</span>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] font-mono text-[var(--ff-text-muted)]">
                <span className="truncate pr-1">{def.unlockCondition}</span>
                <span className="shrink-0 font-semibold">
                  {Math.min(progress, def.targetCount)}/{def.targetCount}
                </span>
              </div>
              <div className="h-1 w-full rounded-full bg-[var(--ff-surface-subtle)] overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${progressPct}%`,
                    backgroundColor: cTheme.accent,
                    opacity: progress > 0 ? 0.85 : 0.25,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </motion.button>
    );
  };

  return (
    <div className="space-y-5">
      {/* 1. LUXURY PASSPORT COVER HERO */}
      <PassportCoverHero
        ownerName={ownerName}
        passportId={collection.passportId}
        unlockedCount={unlockedList.length}
        completionPct={completionPct}
        activitiesCount={collection.activityHistory.length}
        latestStamp={latestStamp}
        favouriteStamps={favouriteStamps}
        lastUpdatedAt={collection.lastUpdatedAt}
        isSyncing={isSyncing}
        onSync={() => syncFromRecordedActivities(true)}
        onExport={handleExportJson}
        onPrint={() => window.print()}
        onSelectStamp={(def) => setSelectedDef(def)}
      />

      {/* 2. NAVIGATION & COLLECTION CONTROLS */}
      <div className="space-y-3 print:hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Primary View Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            <ThemeButton
              variant={viewMode === 'stamps' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setViewMode('stamps')}
            >
              <Award className="w-3.5 h-3.5" />
              <span>Stamp Pages ({STAMP_CATALOG.length})</span>
            </ThemeButton>
            <ThemeButton
              variant={viewMode === 'journey' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setViewMode('journey')}
            >
              <History className="w-3.5 h-3.5" />
              <span>Activity Journey ({collection.activityHistory.length})</span>
            </ThemeButton>
          </div>

          {/* Filter & Layout Controls */}
          {viewMode === 'stamps' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div
                role="group"
                aria-label="Stamp layout mode"
                className="inline-flex rounded-xl p-0.5 bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)]"
              >
                <button
                  type="button"
                  onClick={() => setLayoutMode('categories')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                    layoutMode === 'categories'
                      ? 'bg-[var(--ff-surface-card)] text-[var(--ff-text-primary)] shadow-xs'
                      : 'text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>By Category</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLayoutMode('grid')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                    layoutMode === 'grid'
                      ? 'bg-[var(--ff-surface-card)] text-[var(--ff-text-primary)] shadow-xs'
                      : 'text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]'
                  }`}
                >
                  <Grid className="w-3.5 h-3.5" />
                  <span>All Grid</span>
                </button>
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'unlocked' | 'locked')}
                className="h-9 rounded-xl px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                aria-label="Filter by unlock status"
              >
                <option value="all">All Status ({STAMP_CATALOG.length})</option>
                <option value="unlocked">Unlocked ({unlockedList.length})</option>
                <option value="locked">Locked ({STAMP_CATALOG.length - unlockedList.length})</option>
              </select>

              <select
                value={rarityFilter}
                onChange={(e) => setRarityFilter(e.target.value as 'all' | StampRarity)}
                className="h-9 rounded-xl px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                aria-label="Filter by rarity"
              >
                <option value="all">All Rarities</option>
                <option value="common">Common ({rarityDist.common})</option>
                <option value="uncommon">Uncommon ({rarityDist.uncommon})</option>
                <option value="rare">Rare ({rarityDist.rare})</option>
                <option value="epic">Epic ({rarityDist.epic})</option>
                <option value="legendary">Legendary ({rarityDist.legendary})</option>
                <option value="special_edition">Special Edition ({rarityDist.special_edition})</option>
              </select>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setStatusFilter('all');
                    setRarityFilter('all');
                  }}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-amber-600 dark:text-amber-300 hover:bg-amber-500/10 transition-colors"
                >
                  Reset
                </button>
              )}
            </div>
          )}
        </div>

        {/* 9-Category Identity Filter Strip */}
        {viewMode === 'stamps' && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors shrink-0 ${
                categoryFilter === 'all'
                  ? 'bg-[var(--ff-accent-soft)] text-[var(--ff-accent-text)] border-[var(--ff-accent-border)]'
                  : 'bg-[var(--ff-surface-card)] text-[var(--ff-text-secondary)] border-[var(--ff-border-color)] hover:text-[var(--ff-text-primary)]'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>All Categories (9)</span>
            </button>
            {CATEGORY_ORDER.map((cat) => {
              const cTheme = CATEGORY_VISUAL_SYSTEM[cat];
              const isSelected = categoryFilter === cat;
              const totalCat = STAMP_CATALOG.filter((d) => d.category === cat).length;
              const unlockedCat = STAMP_CATALOG.filter(
                (d) => d.category === cat && Boolean(collection.unlockedStamps[d.stampId])
              ).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(isSelected ? 'all' : cat)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors shrink-0"
                  style={
                    isSelected
                      ? {
                          backgroundColor: cTheme.accentSoft,
                          borderColor: cTheme.borderTint,
                          color: cTheme.accent,
                        }
                      : {
                          backgroundColor: 'var(--ff-surface-card)',
                          borderColor: 'var(--ff-border-color)',
                          color: 'var(--ff-text-secondary)',
                        }
                  }
                >
                  <CategoryMotifIcon category={cat} color={cTheme.accent} size={13} />
                  <span>{cTheme.shortLabel}</span>
                  <span className="text-[10px] font-mono opacity-75">
                    {unlockedCat}/{totalCat}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. STAMP PAGES OR ACTIVITY JOURNEY */}
      {viewMode === 'stamps' ? (
        visibleCatalog.length === 0 ? (
          <ThemeCard className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[var(--ff-surface-muted)] flex items-center justify-center mx-auto text-[var(--ff-text-muted)]">
              <Award className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                No passport stamps match these filters
              </h3>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Try clearing a rarity, status, or category filter to browse all 24 official seals.
              </p>
            </div>
            <ThemeButton
              variant="secondary"
              size="sm"
              onClick={() => {
                setCategoryFilter('all');
                setStatusFilter('all');
                setRarityFilter('all');
              }}
            >
              Show All 24 Stamps
            </ThemeButton>
          </ThemeCard>
        ) : layoutMode === 'categories' ? (
          <div className="space-y-6">
            {groupedByCategory.map(({ category, stamps, unlockedCount, totalInCatalog }) => {
              const cTheme = CATEGORY_VISUAL_SYSTEM[category];
              return (
                <section
                  key={category}
                  aria-label={`${cTheme.label} stamps`}
                  className="space-y-3"
                >
                  {/* Category Folio Header */}
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-2xl border bg-[var(--ff-surface-card)]"
                    style={{ borderColor: cTheme.borderTint }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border"
                        style={{
                          backgroundColor: cTheme.accentSoft,
                          borderColor: cTheme.borderTint,
                          color: cTheme.accent,
                        }}
                      >
                        <CategoryMotifIcon category={category} color={cTheme.accent} size={18} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold tracking-tight text-[var(--ff-text-primary)]">
                            {cTheme.label}
                          </h3>
                          <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--ff-text-muted)]">
                            {cTheme.codePrefix}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--ff-text-muted)] truncate">
                          {cTheme.tagline}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className="px-2.5 py-1 rounded-full text-[11px] font-mono font-bold border"
                        style={{
                          backgroundColor: cTheme.accentSoft,
                          borderColor: cTheme.borderTint,
                          color: cTheme.accent,
                        }}
                      >
                        {unlockedCount}/{totalInCatalog} Collected
                      </span>
                    </div>
                  </div>

                  {/* Category Stamp Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-3.5">
                    {stamps.map((def) => renderStampCard(def))}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-3.5">
            {visibleCatalog.map((def) => renderStampCard(def))}
          </div>
        )
      ) : (
        <div className="space-y-4">
          {/* Quick Custom Activity Logger */}
          <ThemeCard className="p-4 sm:p-5 space-y-3.5">
            <div className="space-y-0.5">
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Log Custom Activity
              </h3>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Record walks, runs, rides, swims, sports, or mobility sessions directly into your passport log.
              </p>
            </div>
            <form onSubmit={handleLogCustom} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <ThemeInput
                placeholder="e.g. Evening campus walk"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                className="lg:col-span-2"
                aria-label="Activity title"
              />
              <select
                value={customCat}
                onChange={(e) => setCustomCat(e.target.value as StampCategory)}
                className="h-10 rounded-xl px-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                aria-label="Activity category"
              >
                <option value="walking">Walking</option>
                <option value="running">Running</option>
                <option value="cycling">Cycling</option>
                <option value="water_sports">Swimming</option>
                <option value="sports">Sports</option>
                <option value="movement">Mobility / Stretching</option>
              </select>
              <ThemeInput
                type="date"
                value={customDate}
                onChange={(e) => setCustomDate(e.target.value)}
                aria-label="Activity date"
              />
              <div className="flex gap-2">
                <ThemeInput
                  type="number"
                  min="1"
                  placeholder="Min"
                  value={customDuration}
                  onChange={(e) => setCustomDuration(e.target.value)}
                  className="w-20"
                  aria-label="Duration in minutes"
                />
                <ThemeButton type="submit" variant="primary" size="sm" className="flex-1">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log</span>
                </ThemeButton>
              </div>
            </form>
          </ThemeCard>

          {/* Chronological Activity Journey */}
          <ThemeCard className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Chronological Activity Journey
              </h3>
              <span className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                {collection.activityHistory.length} recorded
              </span>
            </div>

            {collection.activityHistory.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-[var(--ff-surface-muted)] flex items-center justify-center mx-auto text-[var(--ff-text-muted)]">
                  <Calendar className="w-5 h-5" />
                </div>
                <p className="text-xs text-[var(--ff-text-muted)] max-w-sm mx-auto">
                  No activities recorded in your passport yet. Complete a workout, sport, or log one above to earn your first official seal.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--ff-border-color)]/60 text-xs">
                {collection.activityHistory.slice(0, 30).map((entry) => {
                  const cTheme = CATEGORY_VISUAL_SYSTEM[entry.category] || CATEGORY_VISUAL_SYSTEM.sports;
                  return (
                    <div key={entry.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border"
                          style={{
                            backgroundColor: cTheme.accentSoft,
                            borderColor: cTheme.borderTint,
                            color: cTheme.accent,
                          }}
                        >
                          <CategoryMotifIcon category={entry.category} color={cTheme.accent} size={15} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--ff-text-primary)] truncate">
                            {entry.title}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                            {formatPassportDate(entry.dateKey)} · {cTheme.shortLabel} · {entry.source.replace(/_/g, ' ')}
                          </div>
                        </div>
                      </div>
                      {entry.durationMinutes && (
                        <ThemeBadge tone="info">{entry.durationMinutes} min</ThemeBadge>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </ThemeCard>
        </div>
      )}

      {/* 4. PREMIUM COLLECTOR STAMP DETAIL MODAL */}
      <ThemeModal
        isOpen={Boolean(selectedDef)}
        onClose={() => setSelectedDef(null)}
        title={selectedDef?.title || 'Stamp Details'}
        subtitle={
          selectedDef
            ? `${CATEGORY_VISUAL_SYSTEM[selectedDef.category].label} · ${resolveStampArtwork(selectedDef.stampId, selectedDef.iconKey).code}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {selectedDef && (() => {
          const unlocked = collection.unlockedStamps[selectedDef.stampId];
          const isUnlocked = Boolean(unlocked);
          const isFav = collection.favouriteStampIds.includes(selectedDef.stampId);
          const rTheme = RARITY_VISUAL_SYSTEM[selectedDef.rarity];
          const cTheme = CATEGORY_VISUAL_SYSTEM[selectedDef.category];
          const progress = getStampProgress(
            selectedDef,
            collection.activityHistory,
            unlockedList.length,
            workoutStore.customRoutines.length
          );
          const cappedProgress = Math.min(progress, selectedDef.targetCount);
          const progressPct = Math.min(
            100,
            Math.round((cappedProgress / Math.max(1, selectedDef.targetCount)) * 100)
          );

          return (
            <div className="space-y-4 text-xs">
              {/* Velvet Collector Showcase Stage */}
              <div
                className="relative overflow-hidden rounded-2xl border p-6 flex flex-col items-center justify-center bg-[#080d19]"
                style={{
                  borderColor: isUnlocked ? rTheme.badgeBorder : 'rgba(100,116,139,0.28)',
                }}
              >
                {isUnlocked && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-35 blur-2xl"
                    style={{
                      background: `radial-gradient(circle at 50% 45%, ${rTheme.glowRgba}, transparent 68%)`,
                    }}
                  />
                )}
                <PassportStampSvg
                  stampId={selectedDef.stampId}
                  iconKey={selectedDef.iconKey}
                  category={selectedDef.category}
                  rarity={selectedDef.rarity}
                  unlocked={isUnlocked}
                  size={148}
                  title={selectedDef.title}
                  className="relative"
                />

                <div className="relative mt-4 flex flex-wrap items-center justify-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-[0.12em] border"
                    style={{
                      backgroundColor: rTheme.badgeBg,
                      borderColor: rTheme.badgeBorder,
                      color: rTheme.badgeText,
                    }}
                  >
                    <span>{rTheme.label}</span>
                    <span className="opacity-60">·</span>
                    <span className="font-medium normal-case tracking-normal">{rTheme.metalName}</span>
                  </span>

                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold border"
                    style={{
                      backgroundColor: cTheme.accentSoft,
                      borderColor: cTheme.borderTint,
                      color: cTheme.accent,
                    }}
                  >
                    <CategoryMotifIcon category={selectedDef.category} color={cTheme.accent} size={11} />
                    <span>{cTheme.shortLabel}</span>
                  </span>
                </div>
              </div>

              {/* Description */}
              <p className="text-center text-sm text-[var(--ff-text-secondary)] leading-relaxed px-1">
                {selectedDef.description}
              </p>

              {/* Progress & Unlock Metadata */}
              <div className="p-3.5 rounded-2xl bg-[var(--ff-surface-muted)]/60 border border-[var(--ff-border-color)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--ff-text-muted)]">
                    Unlock Requirement
                  </span>
                  <span className="font-mono text-[11px] font-bold text-[var(--ff-text-primary)]">
                    {isUnlocked ? `${selectedDef.targetCount}/${selectedDef.targetCount}` : `${cappedProgress}/${selectedDef.targetCount}`}
                  </span>
                </div>

                <div className="font-semibold text-[var(--ff-text-primary)]">
                  {selectedDef.unlockCondition}
                </div>

                <AnimatedProgressBar
                  value={isUnlocked ? 100 : progressPct}
                  max={100}
                  heightClass="h-1.5"
                  customColor={isUnlocked ? rTheme.ringPrimary : cTheme.accent}
                  ariaLabel={`${selectedDef.title} unlock progress`}
                />

                {isUnlocked && unlocked?.unlockedAt ? (
                  <div className="pt-1.5 border-t border-[var(--ff-border-color)]/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-mono text-emerald-600 dark:text-emerald-300 font-semibold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Stamped on {formatPassportDate(unlocked.unlockedAt)}
                    </span>
                    {unlocked.sourceActivityType && (
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--ff-text-muted)]">
                        via {unlocked.sourceActivityType.replace(/_/g, ' ')}
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="pt-1.5 border-t border-[var(--ff-border-color)]/60 inline-flex items-center gap-1.5 text-[11px] text-[var(--ff-text-muted)]">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Undiscovered seal — complete the activity requirement to earn</span>
                  </div>
                )}
              </div>

              {/* Pin to Showcase Action */}
              {isUnlocked && (
                <div className="flex justify-center pt-1">
                  <ThemeButton
                    variant={isFav ? 'secondary' : 'primary'}
                    size="sm"
                    onClick={() => {
                      const next = toggleFavouriteStamp(collection, selectedDef.stampId);
                      setCollection(next);
                      savePassportCollection(uid, next);
                      showToast(
                        isFav ? 'Removed from showcase' : 'Added to Favourite Showcase!',
                        'success'
                      );
                    }}
                  >
                    <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current text-amber-500 dark:text-amber-300' : ''}`} />
                    <span>{isFav ? 'Unpin from Showcase' : 'Pin to Showcase'}</span>
                  </ThemeButton>
                </div>
              )}
            </div>
          );
        })()}
      </ThemeModal>
    </div>
  );
};
