import React, { useCallback, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Award,
  BookOpen,
  Calendar,
  Clock,
  Flame,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  Target,
} from 'lucide-react';
import type {
  AchievementPassportSnapshot,
  PassportRarity,
  PassportThemeId,
} from '../../features/achievement-passport/types.ts';
import { resolveWorldPresentation } from '../../features/gamification/worlds/worldRegistry.ts';

interface Props {
  token: string;
}

const RARITY_STYLES: Record<
  PassportRarity,
  { badge: string; border: string; glow: string }
> = {
  common: {
    badge: 'text-slate-200 border-slate-400/30 bg-slate-500/15',
    border: 'border-white/12',
    glow: 'from-slate-400/10 to-transparent',
  },
  uncommon: {
    badge: 'text-emerald-200 border-emerald-400/35 bg-emerald-500/15',
    border: 'border-emerald-400/25',
    glow: 'from-emerald-400/15 to-transparent',
  },
  rare: {
    badge: 'text-sky-200 border-sky-400/40 bg-sky-500/15',
    border: 'border-sky-400/30',
    glow: 'from-sky-400/18 to-transparent',
  },
  epic: {
    badge: 'text-violet-200 border-violet-400/45 bg-violet-500/20',
    border: 'border-violet-400/35',
    glow: 'from-violet-400/22 to-transparent',
  },
  legendary: {
    badge: 'text-amber-200 border-amber-400/50 bg-amber-500/20',
    border: 'border-amber-400/40',
    glow: 'from-amber-400/25 to-transparent',
  },
};

export function PublicAchievementPassportView({ token }: Props) {
  const [snapshot, setSnapshot] = useState<AchievementPassportSnapshot | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  const reducedMotion = Boolean(useReducedMotion());

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');

    fetch(`/api/public/achievement-passport/${encodeURIComponent(token)}`, {
      method: 'GET',
      credentials: 'omit',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (response.status === 404) throw new Error('UNAVAILABLE');
        if (!response.ok) throw new Error('NETWORK');
        return (await response.json()) as { snapshot?: AchievementPassportSnapshot };
      })
      .then((data) => {
        if (!data?.snapshot || data.snapshot.schemaVersion !== 1) {
          throw new Error('UNAVAILABLE');
        }
        setSnapshot(data.snapshot);
        setStatus('ready');
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setStatus(
          error instanceof Error && error.message === 'UNAVAILABLE' ? 'unavailable' : 'error'
        );
      });

    return () => controller.abort();
  }, [token, attempt]);

  if (status === 'loading') {
    return (
      <main
        className="grid min-h-screen place-items-center bg-[#060917] px-6 text-white"
        aria-busy="true"
      >
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="h-10 w-10 rounded-full border-2 border-sky-400/30 border-t-sky-300 animate-spin" />
          <p className="text-sm tracking-wide text-slate-300">Opening Achievement Passport…</p>
        </div>
      </main>
    );
  }

  if (status === 'unavailable') {
    return (
      <main className="grid min-h-screen place-items-center bg-[#060917] px-6 text-center text-white">
        <section className="max-w-md rounded-3xl border border-white/10 bg-slate-900/80 p-8 shadow-2xl backdrop-blur-xl">
          <Shield className="mx-auto h-10 w-10 text-slate-400" aria-hidden="true" />
          <h1 className="mt-4 text-2xl font-bold tracking-tight">Passport unavailable</h1>
          <p className="mt-2 text-sm text-slate-400">
            This public link may have been revoked, rotated, or may not exist.
          </p>
        </section>
      </main>
    );
  }

  if (status === 'error' || !snapshot) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#060917] px-6 text-center text-white">
        <section className="max-w-md rounded-3xl border border-white/10 bg-slate-900/80 p-8 shadow-2xl backdrop-blur-xl">
          <h1 className="text-2xl font-bold tracking-tight">Could not load Passport</h1>
          <p className="mt-2 text-sm text-slate-400">
            Check your internet connection and try again.
          </p>
          <button
            type="button"
            onClick={retry}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-sky-400 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-300"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
        </section>
      </main>
    );
  }

  const worldId: PassportThemeId = snapshot.themeId || 'solo_leveling';
  const world = resolveWorldPresentation(worldId);
  const xpPct =
    snapshot.xp !== undefined && snapshot.xpToNextLevel && snapshot.xpToNextLevel > 0
      ? Math.min(100, Math.round((snapshot.xp / snapshot.xpToNextLevel) * 100))
      : null;

  const enterMotion = reducedMotion
    ? {}
    : {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] as const },
      };

  const statItems: Array<{ label: string; value: string; icon: React.ReactNode }> = [];
  if (snapshot.totalFocusSessions !== undefined) {
    statItems.push({
      label: 'Focus Sessions',
      value: snapshot.totalFocusSessions.toLocaleString(),
      icon: <Target className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.totalFocusMinutes !== undefined) {
    statItems.push({
      label: 'Focus Minutes',
      value: snapshot.totalFocusMinutes.toLocaleString(),
      icon: <Clock className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.completedQuestsCount !== undefined) {
    statItems.push({
      label: 'Quests Cleared',
      value: snapshot.completedQuestsCount.toLocaleString(),
      icon: <Sparkles className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.todayVerifiedPomodoros !== undefined) {
    statItems.push({
      label: 'Today Verified Focus',
      value: `${snapshot.todayVerifiedPomodoros.toLocaleString()}`,
      icon: <Target className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.clearedDungeonsCount !== undefined) {
    statItems.push({
      label: 'Gates Cleared',
      value: snapshot.clearedDungeonsCount.toLocaleString(),
      icon: <Swords className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.completedStudyTopicsCount !== undefined) {
    statItems.push({
      label: 'Study Topics',
      value: snapshot.completedStudyTopicsCount.toLocaleString(),
      icon: <BookOpen className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.academicLevel !== undefined) {
    statItems.push({
      label: 'Academic Level',
      value: `Lv. ${snapshot.academicLevel}`,
      icon: <Award className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.bestStreakDays !== undefined) {
    statItems.push({
      label: 'Best Streak',
      value: `${snapshot.bestStreakDays.toLocaleString()}d`,
      icon: <Flame className="h-4 w-4" aria-hidden="true" />,
    });
  }
  if (snapshot.habitConsistencyPct !== undefined) {
    statItems.push({
      label: 'Habit Consistency',
      value: `${snapshot.habitConsistencyPct}%`,
      icon: <Award className="h-4 w-4" aria-hidden="true" />,
    });
  }

  return (
    <main
      className="relative min-h-screen overflow-x-hidden px-4 py-8 text-white sm:px-8 sm:py-12"
      style={{
        backgroundColor: world.palette.voidBg,
        backgroundImage: `${world.palette.heroGlow}, radial-gradient(circle at 18% 12%, ${world.palette.primaryAccent}1f, transparent 48%)`,
      }}
    >
      <motion.div {...enterMotion} className="relative z-10 mx-auto max-w-5xl space-y-7">
        {/* Holographic Identity Passport Header */}
        <header
          className="relative overflow-hidden rounded-[2rem] border p-6 shadow-2xl backdrop-blur-xl sm:p-10"
          style={{
            background: world.palette.surfaceGlass,
            borderColor: world.palette.borderActive,
            boxShadow: `0 24px 60px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.12)`,
          }}
        >
          {/* Decorative world backdrop scrim */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-35"
            style={{
              backgroundImage: world.palette.scrimGradient,
            }}
          />

          <div className="relative z-10 flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: world.palette.primaryAccent }}
                aria-hidden="true"
              />
              <p
                className="text-[11px] font-semibold uppercase tracking-[0.28em]"
                style={{ color: world.palette.primaryAccent }}
              >
                FOCUSFLOW / ACHIEVEMENT PASSPORT
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-semibold tracking-wider text-slate-200">
                READ-ONLY
              </span>
              <span
                className="rounded-full border px-3 py-1 text-[11px] font-semibold tracking-wider"
                style={{
                  borderColor: world.palette.borderSubtle,
                  color: world.palette.goldAccent,
                  backgroundColor: 'rgba(255,255,255,0.04)',
                }}
              >
                {snapshot.metricTrust === 'server-derived'
                  ? 'SERVER SNAPSHOT'
                  : 'OWNER-PUBLISHED SNAPSHOT'}
              </span>
            </div>
          </div>

          <div className="relative z-10 mt-6 flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4 sm:gap-6">
              {snapshot.avatarUrl && (
                <img
                  src={snapshot.avatarUrl}
                  alt={`${snapshot.displayName || 'FocusFlow player'} avatar`}
                  width={80}
                  height={80}
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 shrink-0 rounded-2xl border object-cover shadow-lg sm:h-20 sm:w-20"
                  style={{ borderColor: world.palette.borderActive }}
                />
              )}
              <div className="min-w-0">
                <h1 className="truncate text-3xl font-black tracking-tight text-white sm:text-5xl">
                  {snapshot.displayName || 'FocusFlow Player'}
                </h1>
                {(snapshot.rankCode || snapshot.rankTitle) && (
                  <p
                    className="mt-2 text-base font-semibold sm:text-lg"
                    style={{ color: world.palette.primaryAccent }}
                  >
                    {snapshot.rankCode ? `${snapshot.rankCode}-Rank` : ''}
                    {snapshot.rankCode && snapshot.rankTitle ? ' · ' : ''}
                    {snapshot.rankTitle || ''}
                  </p>
                )}
                {snapshot.themeId && (
                  <p className="mt-1 text-xs uppercase tracking-[0.2em] text-slate-400">
                    {world.environmentTag}
                  </p>
                )}
              </div>
            </div>

            {snapshot.level !== undefined && (
              <div
                className="min-w-[200px] rounded-2xl border p-4 backdrop-blur-md"
                style={{
                  background: world.palette.surfaceElevated,
                  borderColor: world.palette.borderSubtle,
                }}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-xs font-semibold uppercase tracking-widest text-slate-400">
                    Level
                  </span>
                  <span className="text-2xl font-black text-white">Lv. {snapshot.level}</span>
                </div>
                {snapshot.xp !== undefined && (
                  <p className="mt-1 text-xs text-slate-300">
                    {snapshot.xp.toLocaleString()} XP
                    {snapshot.xpToNextLevel
                      ? ` / ${snapshot.xpToNextLevel.toLocaleString()} XP`
                      : ''}
                  </p>
                )}
                {xpPct !== null && (
                  <div
                    className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/10"
                    role="progressbar"
                    aria-valuenow={xpPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Level experience progress"
                  >
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${xpPct}%`,
                        background: `linear-gradient(90deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Aggregate Stat Cards */}
        {statItems.length > 0 && (
          <section aria-labelledby="passport-metrics-heading" className="space-y-3">
            <h2
              id="passport-metrics-heading"
              className="text-sm font-bold uppercase tracking-[0.22em] text-slate-300"
            >
              Progress Overview
            </h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {statItems.map((item) => (
                <div
                  key={item.label}
                  className="rounded-2xl border p-4 backdrop-blur-md"
                  style={{
                    background: world.palette.surfaceGlass,
                    borderColor: world.palette.borderSubtle,
                  }}
                >
                  <div
                    className="flex items-center gap-2 text-xs font-medium text-slate-400"
                    style={{ color: world.palette.primaryAccent }}
                  >
                    {item.icon}
                    <span className="text-slate-300">{item.label}</span>
                  </div>
                  <p className="mt-2.5 text-2xl font-extrabold tracking-tight text-white">
                    {item.value}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Achievement Collection */}
        {snapshot.achievements && snapshot.achievements.length > 0 && (
          <section aria-labelledby="passport-achievements-heading" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2
                id="passport-achievements-heading"
                className="text-xl font-bold tracking-tight text-white"
              >
                Achievement Collection
              </h2>
              <span className="text-xs font-medium text-slate-400">
                {snapshot.achievements.length} unlocked
              </span>
            </div>
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {snapshot.achievements.map((achievement, index) => {
                const rarityStyle = RARITY_STYLES[achievement.rarity] ?? RARITY_STYLES.common;
                const cardMotion = reducedMotion
                  ? {}
                  : {
                      initial: { opacity: 0, y: 10 },
                      animate: { opacity: 1, y: 0 },
                      transition: {
                        duration: 0.3,
                        delay: Math.min(index * 0.045, 0.35),
                      },
                    };
                return (
                  <motion.article
                    key={achievement.id}
                    {...cardMotion}
                    className={`relative overflow-hidden rounded-2xl border bg-gradient-to-br ${rarityStyle.glow} ${rarityStyle.border} p-4 backdrop-blur-md`}
                    style={{ backgroundColor: world.palette.surfaceGlass }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${rarityStyle.badge}`}
                      >
                        {achievement.rarity}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {achievement.unlockedAtMonth || 'Date not recorded'}
                      </span>
                    </div>
                    <h3 className="mt-3 text-base font-bold text-white">{achievement.title}</h3>
                    {achievement.description && (
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                        {achievement.description}
                      </p>
                    )}
                  </motion.article>
                );
              })}
            </div>
          </section>
        )}

        {/* Verified Academic Milestones */}
        {snapshot.academicMilestones && snapshot.academicMilestones.length > 0 && (
          <section aria-labelledby="passport-academic-milestones-heading" className="space-y-3">
            <h2
              id="passport-academic-milestones-heading"
              className="text-xl font-bold tracking-tight text-white"
            >
              Verified Academic Milestones
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {snapshot.academicMilestones.map((m) => (
                <div
                  key={m.id}
                  className="rounded-2xl border p-3.5 backdrop-blur-md"
                  style={{
                    background: world.palette.surfaceGlass,
                    borderColor: world.palette.borderSubtle,
                  }}
                >
                  <p className="font-semibold text-white text-sm">{m.title}</p>
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-400">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    {m.occurredAtMonth || 'Date not recorded'}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Milestone Timeline */}
        {snapshot.timeline && snapshot.timeline.length > 0 && (
          <section aria-labelledby="passport-timeline-heading" className="space-y-3">
            <h2
              id="passport-timeline-heading"
              className="text-xl font-bold tracking-tight text-white"
            >
              Milestone Timeline
            </h2>
            <ol
              className="space-y-3 border-l pl-5"
              style={{ borderColor: world.palette.borderActive }}
            >
              {snapshot.timeline.map((milestone) => (
                <li
                  key={milestone.id}
                  className="relative rounded-xl border p-3.5 backdrop-blur-md"
                  style={{
                    background: world.palette.surfaceGlass,
                    borderColor: world.palette.borderSubtle,
                  }}
                >
                  <span
                    className="absolute -left-[1.58rem] top-5 h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: world.palette.primaryAccent }}
                    aria-hidden="true"
                  />
                  <p className="font-semibold text-white">{milestone.title}</p>
                  <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-slate-400">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    {milestone.occurredAtMonth || 'Date not recorded'}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* Honest Read-Only & Trust Footer */}
        <footer className="border-t border-white/10 pt-5 text-xs text-slate-400">
          <p>
            Owner-published FocusFlow snapshot · Published{' '}
            {new Date(snapshot.publishedAt).toLocaleString()}
          </p>
          <p className="mt-1">
            This page is read-only. It does not grant access to private FocusFlow tasks, finances,
            study notes, or account settings.
          </p>
        </footer>
      </motion.div>
    </main>
  );
}
