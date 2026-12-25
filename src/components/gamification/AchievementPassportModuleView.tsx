import React, { useCallback, useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Award,
  BookOpen,
  Calendar,
  Clock,
  Eye,
  Flame,
  Lock,
  Palette,
  QrCode,
  Shield,
  Sparkles,
  Swords,
  Target,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { clientDataCache } from '../../lib/dataCache.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import { ThemeBadge, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  getTitleEligibility,
  loadHunterState,
  xpNeededForLevel,
} from '../../features/gamification/hunterSystemEngine.ts';
import {
  getThemeSkin,
  loadGameModeSettings,
  resolveThemeRank,
  type GameThemeId,
} from '../../features/gamification/gameMode/gameModeStore.ts';
import { resolveWorldPresentation } from '../../features/gamification/worlds/worldRegistry.ts';
import {
  DEFAULT_PASSPORT_VISIBILITY,
  type PassportVisibility,
} from '../../features/achievement-passport/types.ts';
import {
  buildPublicPassportProjection,
  type PassportSourceInput,
} from '../../features/achievement-passport/publicProjection.ts';
import { computeVerifiedPassportMetrics } from '../../features/achievement-passport/passportMetrics.ts';
import { AchievementPassportQrCard } from './AchievementPassportQrCard.tsx';

const THEME_OPTIONS: Array<{ id: GameThemeId; label: string }> = [
  { id: 'solo_leveling', label: 'Solo Leveling' },
  { id: 'jujutsu_kaisen', label: 'Jujutsu Kaisen' },
  { id: 'soulsborne', label: 'Soulsborne' },
  { id: 'cyberpunk', label: 'Cyberpunk Netrunner' },
  { id: 'minimal_rpg', label: 'Minimal RPG' },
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
  const reducedMotion = Boolean(useReducedMotion());

  const gameMode = useMemo(() => loadGameModeSettings(uid), [uid]);
  const hunter = useMemo(() => loadHunterState(uid, todayStr), [uid, todayStr]);

  const [themeOverride, setThemeOverride] = useState<GameThemeId>(
    () => gameMode.activeTheme || 'solo_leveling'
  );
  const [liveVisibility, setLiveVisibility] = useState<PassportVisibility>(
    DEFAULT_PASSPORT_VISIBILITY
  );

  const handleVisibilityChange = useCallback((next: PassportVisibility) => {
    setLiveVisibility(next);
  }, []);

  const skin = useMemo(() => getThemeSkin(themeOverride), [themeOverride]);
  const world = useMemo(() => resolveWorldPresentation(themeOverride), [themeOverride]);

  const rankInfo = useMemo(
    () => resolveThemeRank(hunter.totalPomodoros, skin.ranks),
    [hunter.totalPomodoros, skin.ranks]
  );

  const titleEligibility = useMemo(
    () => getTitleEligibility(hunter, { resolvedMistakesCount: 0 }),
    [hunter]
  );

  // Use only already-cached application records — zero extra Firestore reads on mount.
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

    return {
      displayName: user?.name || firebaseUser?.displayName || 'FocusFlow Hunter',
      avatarUrl: firebaseUser?.photoURL ?? null,
      themeId: themeOverride,
      rankCode: rankInfo.current.rank,
      rankTitle: rankInfo.current.title,
      level: hunter.level,
      xp: hunter.xp,
      xpToNextLevel: xpNeededForLevel(hunter.level),
      totalFocusSessions: verifiedMetrics.totalFocusSessions,
      totalFocusMinutes: verifiedMetrics.totalFocusMinutes,
      completedQuestsCount: verifiedMetrics.completedQuestsCount,
      todayVerifiedPomodoros: verifiedMetrics.todayVerifiedPomodoros,
      clearedDungeonsCount: clearedDungeons.length,
      completedStudyTopicsCount: verifiedMetrics.completedStudyTopicsCount,
      academicLevel: hunter.academic?.academicLevel,
      academicMilestones,
      habitConsistencyPct: verifiedMetrics.habitConsistencyPct,
      bestStreakDays: verifiedMetrics.bestStreakDays,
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
    rankInfo.current.rank,
    rankInfo.current.title,
  ]);

  const previewSnapshot = useMemo(
    () =>
      buildPublicPassportProjection(
        passportSource,
        liveVisibility,
        new Date().toISOString(),
        'owner-published'
      ),
    [passportSource, liveVisibility]
  );

  const xpPct =
    previewSnapshot.xp !== undefined &&
    previewSnapshot.xpToNextLevel &&
    previewSnapshot.xpToNextLevel > 0
      ? Math.min(100, Math.round((previewSnapshot.xp / previewSnapshot.xpToNextLevel) * 100))
      : 0;

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, y: 10 }}
      animate={reducedMotion ? undefined : { opacity: 1, y: 0 }}
      transition={reducedMotion ? { duration: 0 } : { duration: 0.24, ease: 'easeOut' }}
      className="space-y-6"
    >
      <ThemeCard className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-sky-500/15 text-sky-400 shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-extrabold text-[var(--ff-text-primary)]">
                Achievement Passport QR
              </h1>
              <ThemeBadge tone="info">Zero Automatic Reads</ThemeBadge>
              {!gameMode.gameModeEnabled && (
                <ThemeBadge tone="neutral">Works with Game Mode OFF</ThemeBadge>
              )}
            </div>
            <p className="text-xs text-[var(--ff-text-muted)] mt-0.5">
              Publish an allowlisted, owner-published snapshot of your rank and milestones via QR code. Sharing stays OFF until you publish.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="flex items-center gap-1.5 text-xs text-[var(--ff-text-secondary)]">
            <Palette className="w-3.5 h-3.5 text-sky-400" />
            <span>Passport Theme:</span>
            <select
              value={themeOverride}
              onChange={(e) => setThemeOverride(e.target.value as GameThemeId)}
              aria-label="Passport Theme Override"
              className="h-9 rounded-xl px-2.5 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              {THEME_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          {gameMode.gameModeEnabled && (
            <button
              type="button"
              onClick={() => setCurrentTab('hunter_system')}
              className="h-9 px-3 rounded-xl border border-[var(--ff-border-color)] text-xs font-medium text-[var(--ff-text-secondary)] hover:bg-[var(--ff-surface-muted)] transition-colors"
            >
              Open Hunter System
            </button>
          )}
        </div>
      </ThemeCard>

      <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr] items-start">
        <div>
          <AchievementPassportQrCard
            uid={uid}
            isAuthenticated={isAuthenticated}
            source={passportSource}
            onNotify={showToast}
            onVisibilityChange={handleVisibilityChange}
          />
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--ff-text-primary)]">
              <Eye className="w-4 h-4 text-sky-400" />
              <span>Live Public Passport Preview</span>
            </div>
            <span className="text-[11px] text-[var(--ff-text-muted)]">
              Exact view seen when QR is scanned
            </span>
          </div>

          <section
            aria-label="Live Public Passport Preview"
            className="rounded-3xl border border-white/15 bg-slate-950/90 p-5 sm:p-6 text-slate-100 shadow-2xl space-y-5 relative overflow-hidden"
            style={{
              backgroundImage: world.palette.heroGlow,
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-300">
                <Shield className="w-3.5 h-3.5" />
                Owner-published FocusFlow snapshot
              </span>
              {previewSnapshot.themeId && (
                <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400">
                  {skin.name}
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                {previewSnapshot.avatarUrl ? (
                  <img
                    src={previewSnapshot.avatarUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-2xl object-cover border border-white/20 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-2xl border border-white/15 bg-white/5 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5 text-sky-300" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-base font-bold text-white truncate">
                    {previewSnapshot.displayName || 'Anonymous FocusFlow Member'}
                  </div>
                  <div className="text-xs text-slate-400">
                    {previewSnapshot.rankTitle || 'Rank Hidden'}
                    {previewSnapshot.level !== undefined
                      ? ` · Lv. ${previewSnapshot.level}`
                      : ''}
                  </div>
                </div>
              </div>

              {previewSnapshot.rankCode && (
                <div className="px-3 py-1.5 rounded-xl border border-sky-400/40 bg-sky-500/15 font-mono text-sm font-extrabold text-sky-200 shrink-0">
                  {previewSnapshot.rankCode}-RANK
                </div>
              )}
            </div>

            {previewSnapshot.level !== undefined && previewSnapshot.xp !== undefined && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                  <span>Level {previewSnapshot.level}</span>
                  <span>
                    {previewSnapshot.xp} / {previewSnapshot.xpToNextLevel || 100} XP
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-400"
                    style={{ width: `${xpPct}%` }}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {liveVisibility.focusTotals && (
                <div className="p-3 rounded-2xl border border-white/10 bg-white/[0.03]">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400">
                    <Clock className="w-3.5 h-3.5 text-sky-400" /> Focus
                  </div>
                  <div className="mt-1 font-bold text-white">
                    {previewSnapshot.totalFocusSessions ?? 0} sessions ·{' '}
                    {previewSnapshot.totalFocusMinutes !== undefined
                      ? `${previewSnapshot.totalFocusMinutes}m`
                      : 'Duration unavailable'}
                  </div>
                </div>
              )}

              {liveVisibility.questTotals && (
                <div className="p-3 rounded-2xl border border-white/10 bg-white/[0.03]">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400">
                    <Swords className="w-3.5 h-3.5 text-violet-400" /> Quests &amp; Gates
                  </div>
                  <div className="mt-1 font-bold text-white">
                    {previewSnapshot.clearedDungeonsCount ?? 0} gates ·{' '}
                    {previewSnapshot.completedQuestsCount !== undefined
                      ? `${previewSnapshot.completedQuestsCount} quests`
                      : `${previewSnapshot.todayVerifiedPomodoros ?? 0} today`}
                  </div>
                </div>
              )}

              {liveVisibility.studyAggregate && (
                <div className="p-3 rounded-2xl border border-white/10 bg-white/[0.03]">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400">
                    <BookOpen className="w-3.5 h-3.5 text-emerald-400" /> Study
                  </div>
                  <div className="mt-1 font-bold text-white">
                    {previewSnapshot.completedStudyTopicsCount !== undefined
                      ? `${previewSnapshot.completedStudyTopicsCount} topics`
                      : 'Topics cached on open'}
                    {previewSnapshot.academicLevel !== undefined
                      ? ` · Acad. Lv.${previewSnapshot.academicLevel}`
                      : ''}
                  </div>
                  {previewSnapshot.academicMilestones &&
                    previewSnapshot.academicMilestones.length > 0 && (
                      <div className="mt-1 text-[10px] text-emerald-300">
                        {previewSnapshot.academicMilestones.length} verified academic milestone
                        {previewSnapshot.academicMilestones.length === 1 ? '' : 's'}
                      </div>
                    )}
                </div>
              )}

              {liveVisibility.habitAggregate && (
                <div className="p-3 rounded-2xl border border-white/10 bg-white/[0.03]">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-400">
                    <Flame className="w-3.5 h-3.5 text-amber-400" /> Habits
                  </div>
                  <div className="mt-1 font-bold text-white">
                    {previewSnapshot.habitConsistencyPct !== undefined
                      ? `${previewSnapshot.habitConsistencyPct}% · ${previewSnapshot.bestStreakDays ?? 0}d best`
                      : 'Unavailable (open Habits to cache)'}
                  </div>
                </div>
              )}
            </div>

            {previewSnapshot.achievements && previewSnapshot.achievements.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  <Award className="w-3.5 h-3.5 text-amber-400" />
                  <span>Unlocked Achievements ({previewSnapshot.achievements.length})</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {previewSnapshot.achievements.slice(0, 6).map((ach) => (
                    <span
                      key={ach.id}
                      className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200"
                    >
                      {ach.title} ({ach.rarity} · {ach.unlockedAtMonth || 'Date not recorded'})
                    </span>
                  ))}
                </div>
              </div>
            )}

            {previewSnapshot.timeline && previewSnapshot.timeline.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  <Target className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Milestone Timeline ({previewSnapshot.timeline.length})</span>
                </div>
                <div className="space-y-1.5">
                  {previewSnapshot.timeline.slice(0, 4).map((ms) => (
                    <div
                      key={ms.id}
                      className="flex items-center justify-between text-xs px-3 py-1.5 rounded-xl bg-white/[0.03] border border-white/10"
                    >
                      <span className="truncate text-slate-200">{ms.title}</span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0 ml-2 flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {ms.occurredAtMonth || 'Date not recorded'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <ThemeCard className="p-4 space-y-2 text-xs">
            <div className="font-semibold text-[var(--ff-text-primary)] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-emerald-500" />
              <span>Never Included in Your Public Passport</span>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-[var(--ff-text-muted)]">
              {NEVER_INCLUDED_ITEMS.map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </ThemeCard>
        </div>
      </div>
    </motion.div>
  );
};
