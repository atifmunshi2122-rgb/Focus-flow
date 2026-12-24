import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Download,
  History,
  Plus,
  Printer,
  RefreshCw,
  Star,
} from 'lucide-react';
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
  ActivityStampDefinition,
  PassportActivityEntry,
  PassportCollection,
  StampCategory,
  StampRarity,
} from '../../../types/fitnessPassport.ts';
import { PassportStampSvg } from './PassportStampSvg.tsx';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput, ThemeModal } from '../../ui/ThemePrimitives.tsx';

interface FitnessPassportViewProps {
  uid: string;
  ownerName: string;
  workoutStore: HomeWorkoutStore;
}

const RARITY_TONE: Record<StampRarity, 'neutral' | 'success' | 'info' | 'accent' | 'warning' | 'danger'> = {
  common: 'neutral',
  uncommon: 'success',
  rare: 'info',
  epic: 'accent',
  legendary: 'warning',
  special_edition: 'danger',
};

export const FitnessPassportView: React.FC<FitnessPassportViewProps> = ({
  uid,
  ownerName,
  workoutStore,
}) => {
  const { showToast } = useApp();
  const [collection, setCollection] = useState<PassportCollection>(() => getPassportCollection(uid));
  const [viewMode, setViewMode] = useState<'stamps' | 'journey'>('stamps');
  const [statusFilter, setStatusFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const [rarityFilter, setRarityFilter] = useState<'all' | StampRarity>('all');
  const [selectedDef, setSelectedDef] = useState<ActivityStampDefinition | null>(null);

  // Custom activity logger state
  const [customTitle, setCustomTitle] = useState('');
  const [customCat, setCustomCat] = useState<StampCategory>('walking');
  const [customDuration, setCustomDuration] = useState('30');
  const [customDate, setCustomDate] = useState(getTodayKey());

  // Account switching safety
  useEffect(() => {
    setCollection(getPassportCollection(uid));
  }, [uid]);

  const syncFromRecordedActivities = (showMessage = true) => {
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
    if (showMessage) {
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
      if (statusFilter === 'unlocked' && !isUnlocked) return false;
      if (statusFilter === 'locked' && isUnlocked) return false;
      if (rarityFilter !== 'all' && def.rarity !== rarityFilter) return false;
      return true;
    });
  }, [collection, statusFilter, rarityFilter]);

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

  const favouriteStamps = collection.favouriteStampIds
    .map((id) => collection.unlockedStamps[id])
    .filter(Boolean);

  return (
    <div className="space-y-4">
      {/* Passport Cover Header */}
      <ThemeCard className="p-5 border border-amber-500/35 bg-gradient-to-br from-slate-900/90 via-indigo-950/50 to-slate-900/90 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-700 dark:text-amber-300">
              <BookOpen className="w-3.5 h-3.5" />
              <span>Official Digital Collectible</span>
            </div>
            <h2 className="text-xl font-black tracking-tight text-white">MY FITNESS PASSPORT</h2>
            <p className="text-xs text-slate-300">
              Holder: <strong className="text-white">{ownerName || 'FocusFlow Explorer'}</strong> · ID:{' '}
              <span className="font-mono text-amber-700 dark:text-amber-300">{collection.passportId}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeButton variant="secondary" size="sm" onClick={() => syncFromRecordedActivities(true)}>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync Stamps</span>
            </ThemeButton>
            <ThemeButton variant="secondary" size="sm" onClick={handleExportJson}>
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </ThemeButton>
            <ThemeButton variant="ghost" size="sm" onClick={() => window.print()}>
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </ThemeButton>
          </div>
        </div>

        {/* Cover KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <div className="text-[10px] uppercase text-slate-400">Collected</div>
            <div className="text-lg font-mono font-bold text-amber-700 dark:text-amber-300">
              {unlockedList.length}/{STAMP_CATALOG.length}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <div className="text-[10px] uppercase text-slate-400">Completion</div>
            <div className="text-lg font-mono font-bold text-emerald-700 dark:text-emerald-300">{completionPct}%</div>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <div className="text-[10px] uppercase text-slate-400">Activities Logged</div>
            <div className="text-lg font-mono font-bold text-sky-700 dark:text-sky-300">
              {collection.activityHistory.length}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <div className="text-[10px] uppercase text-slate-400">Latest Stamp</div>
            <div className="text-xs font-bold text-white truncate mt-1">
              {latestStamp ? latestStamp.title : 'Complete an activity!'}
            </div>
          </div>
        </div>

        {/* Showcase Favourites */}
        {favouriteStamps.length > 0 && (
          <div className="space-y-1.5 pt-1 border-t border-white/10">
            <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300 inline-flex items-center gap-1">
              <Star className="w-3 h-3 fill-current" /> Favourite Showcase
            </div>
            <div className="flex flex-wrap gap-2">
              {favouriteStamps.map((s) => (
                <div
                  key={s.stampId}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-[11px] font-semibold text-amber-200"
                >
                  <Award className="w-3 h-3" />
                  <span>{s.title}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </ThemeCard>

      {/* View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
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

        {viewMode === 'stamps' && (
          <div className="flex flex-wrap gap-2 text-xs">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'unlocked' | 'locked')}
              className="h-9 rounded-lg px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              aria-label="Filter by unlock status"
            >
              <option value="all">All Status</option>
              <option value="unlocked">Unlocked</option>
              <option value="locked">Locked</option>
            </select>
            <select
              value={rarityFilter}
              onChange={(e) => setRarityFilter(e.target.value as 'all' | StampRarity)}
              className="h-9 rounded-lg px-2.5 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              aria-label="Filter by rarity"
            >
              <option value="all">All Rarities</option>
              <option value="common">Common ({rarityDist.common})</option>
              <option value="uncommon">Uncommon ({rarityDist.uncommon})</option>
              <option value="rare">Rare ({rarityDist.rare})</option>
              <option value="epic">Epic ({rarityDist.epic})</option>
              <option value="legendary">Legendary ({rarityDist.legendary})</option>
              <option value="special_edition">Special ({rarityDist.special_edition})</option>
            </select>
          </div>
        )}
      </div>

      {viewMode === 'stamps' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {visibleCatalog.map((def) => {
            const unlocked = collection.unlockedStamps[def.stampId];
            const progress = getStampProgress(
              def,
              collection.activityHistory,
              unlockedList.length,
              workoutStore.customRoutines.length
            );
            return (
              <button
                key={def.stampId}
                type="button"
                onClick={() => setSelectedDef(def)}
                className={`p-3.5 rounded-2xl border text-center flex flex-col items-center gap-2 transition hover:-translate-y-0.5 ${
                  unlocked
                    ? 'bg-[var(--ff-surface-card)] border-amber-500/35 shadow-sm'
                    : 'bg-[var(--ff-surface-muted)]/35 border-[var(--ff-border-color)]'
                }`}
              >
                <PassportStampSvg iconKey={def.iconKey} rarity={def.rarity} unlocked={Boolean(unlocked)} />
                <div className="space-y-0.5 w-full">
                  <div className="text-xs font-bold text-[var(--ff-text-primary)] truncate">
                    {def.title}
                  </div>
                  <ThemeBadge tone={RARITY_TONE[def.rarity]}>
                    {def.rarity.replace('_', ' ')}
                  </ThemeBadge>
                </div>
                <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                  {unlocked && unlocked.unlockedAt
                    ? `Unlocked ${unlocked.unlockedAt.slice(0, 10)}`
                    : `${Math.min(progress, def.targetCount)}/${def.targetCount} · ${def.unlockCondition}`}
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Quick Custom Activity Logger */}
          <ThemeCard className="p-4 space-y-3">
            <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">
              Log Custom Activity (Walking / Running / Cycling / Swimming)
            </h4>
            <form onSubmit={handleLogCustom} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <ThemeInput
                placeholder="e.g. Evening campus walk"
                value={customTitle}
                onChange={(e) => setCustomTitle(e.target.value)}
                className="lg:col-span-2"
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
              />
              <div className="flex gap-2">
                <ThemeInput
                  type="number"
                  min="1"
                  placeholder="Min"
                  value={customDuration}
                  onChange={(e) => setCustomDuration(e.target.value)}
                  className="w-20"
                />
                <ThemeButton type="submit" variant="primary" size="sm" className="flex-1">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Log</span>
                </ThemeButton>
              </div>
            </form>
          </ThemeCard>

          <ThemeCard className="p-4 space-y-2">
            <h4 className="text-xs font-bold text-[var(--ff-text-primary)]">
              Chronological Activity Journey
            </h4>
            {collection.activityHistory.length === 0 ? (
              <p className="text-xs text-[var(--ff-text-muted)] py-4 text-center">
                No activities recorded in your passport yet. Complete a workout, sport, or log one above!
              </p>
            ) : (
              <div className="divide-y divide-[var(--ff-border-color)]/60 text-xs">
                {collection.activityHistory.slice(0, 30).map((entry) => (
                  <div key={entry.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--ff-text-primary)] truncate">
                        {entry.title}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                        {entry.dateKey} · {entry.category.replace('_', ' ')} · {entry.source.replace('_', ' ')}
                      </div>
                    </div>
                    {entry.durationMinutes && (
                      <ThemeBadge tone="info">{entry.durationMinutes} min</ThemeBadge>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ThemeCard>
        </div>
      )}

      {/* Stamp Detail Modal */}
      <ThemeModal
        isOpen={Boolean(selectedDef)}
        onClose={() => setSelectedDef(null)}
        title={selectedDef?.title || 'Stamp Details'}
        maxWidthClass="max-w-sm"
      >
        {selectedDef && (() => {
          const unlocked = collection.unlockedStamps[selectedDef.stampId];
          const isFav = collection.favouriteStampIds.includes(selectedDef.stampId);
          return (
            <div className="flex flex-col items-center text-center space-y-3 text-xs">
              <PassportStampSvg
                iconKey={selectedDef.iconKey}
                rarity={selectedDef.rarity}
                unlocked={Boolean(unlocked)}
                size={112}
              />
              <ThemeBadge tone={RARITY_TONE[selectedDef.rarity]}>
                {selectedDef.rarity.replace('_', ' ')}
              </ThemeBadge>
              <p className="text-[var(--ff-text-secondary)]">{selectedDef.description}</p>
              <div className="w-full p-3 rounded-xl bg-[var(--ff-surface-muted)]/60 border border-[var(--ff-border-color)] space-y-1">
                <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Unlock Condition</div>
                <div className="font-semibold text-[var(--ff-text-primary)]">
                  {selectedDef.unlockCondition}
                </div>
                {unlocked?.unlockedAt && (
                  <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300">
                    Unlocked on {unlocked.unlockedAt.slice(0, 10)}
                  </div>
                )}
              </div>
              {unlocked && (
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
                  <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-current text-amber-700 dark:text-amber-300' : ''}`} />
                  <span>{isFav ? 'Unpin from Showcase' : 'Pin to Showcase'}</span>
                </ThemeButton>
              )}
            </div>
          );
        })()}
      </ThemeModal>
    </div>
  );
};
