import React, { useEffect, useRef, useState } from 'react';
import { Crown, Power, Sparkles, Swords } from 'lucide-react';
import {
  GAME_THEME_SKINS,
  type GameModeSettings,
  type GameThemeId,
  type GameThemeSkin,
  type ThemeRankTier,
} from '../../../features/gamification/gameMode/gameModeStore.ts';
import type {
  WorldPresentationAdapter,
  WorldTabId,
} from '../../../features/gamification/worlds/worldRegistry.ts';

interface WorldHeroBannerProps {
  skin: GameThemeSkin;
  world: WorldPresentationAdapter;
  gameMode: GameModeSettings;
  rankCurrent: ThemeRankTier;
  rankNext: ThemeRankTier | null;
  rankProgressPct: number;
  level: number;
  xp: number;
  xpCap: number;
  xpPct: number;
  totalPomodoros: number;
  coins: number;
  soldiersCount: number;
  equippedTitle: string;
  activeTab: WorldTabId;
  reducedMotion: boolean;
  onSelectTab: (tab: WorldTabId) => void;
  onChangeTheme: (themeId: GameThemeId) => void;
  onToggleImmersion: () => void;
  onTurnOff: () => void;
}

const TAB_ORDER: readonly WorldTabId[] = [
  'status',
  'quests',
  'dungeons',
  'legion',
  'shop',
  'replay',
];

export const WorldHeroBanner: React.FC<WorldHeroBannerProps> = ({
  skin,
  world,
  gameMode,
  rankCurrent,
  rankNext,
  rankProgressPct,
  level,
  xp,
  xpCap,
  xpPct,
  totalPomodoros,
  coins,
  soldiersCount,
  equippedTitle,
  activeTab,
  reducedMotion,
  onSelectTab,
  onChangeTheme,
  onToggleImmersion,
  onTurnOff,
}) => {
  const heroRef = useRef<HTMLElement | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [ambientActive, setAmbientActive] = useState(true);

  useEffect(() => {
    setImgFailed(false);
  }, [world.heroAsset.src]);

  // Pause subtle ambient glow drift when offscreen or document hidden
  useEffect(() => {
    if (reducedMotion || gameMode.immersionLevel !== 'full') {
      setAmbientActive(false);
      return;
    }
    let inView = true;
    const update = () => {
      setAmbientActive(inView && typeof document !== 'undefined' && !document.hidden);
    };
    const onVisibility = () => update();
    document.addEventListener('visibilitychange', onVisibility);

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && heroRef.current) {
      observer = new IntersectionObserver(
        (entries) => {
          inView = Boolean(entries[0]?.isIntersecting);
          update();
        },
        { threshold: 0.1 }
      );
      observer.observe(heroRef.current);
    }
    update();

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
    };
  }, [reducedMotion, gameMode.immersionLevel]);

  return (
    <section
      ref={heroRef}
      aria-label={`${skin.osTitle} World Environment`}
      className="relative overflow-hidden rounded-2xl border text-slate-100 shadow-2xl"
      style={{
        backgroundColor: world.palette.voidBg,
        borderColor: world.palette.borderActive,
      }}
    >
      {/* Layer 1: Original World Artwork with safe fallback */}
      {!imgFailed && (
        <img
          src={world.heroAsset.src}
          alt={world.heroAsset.decorative ? '' : world.heroAsset.alt}
          aria-hidden={world.heroAsset.decorative}
          loading={world.heroAsset.loading}
          onError={() => setImgFailed(true)}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-85 transition-opacity duration-300"
          style={{ objectPosition: world.heroAsset.focalPoint }}
        />
      )}

      {/* Layer 2: Restrained Atmospheric Rim Light (pauses when hidden/offscreen) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          ambientActive ? 'opacity-90' : 'opacity-45'
        }`}
        style={{ background: world.palette.heroGlow }}
      />

      {/* Layer 3: Contrast Legibility Scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: world.palette.scrimGradient }}
      />

      {/* Layer 4: Foreground World Composition */}
      <div className="relative z-10 p-4 sm:p-6 space-y-5">
        {/* Top Controls Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-3 py-1 backdrop-blur-md">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: world.palette.primaryAccent }}
            />
            <span className="font-mono text-[11px] font-bold tracking-widest text-slate-200">
              {world.environmentTag}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="hunter-world-selector">
              Select Active World
            </label>
            <select
              id="hunter-world-selector"
              value={gameMode.activeTheme}
              onChange={(e) => onChangeTheme(e.target.value as GameThemeId)}
              className="rounded-lg border border-white/20 bg-slate-950/80 px-2.5 py-1.5 text-xs font-semibold text-slate-100 backdrop-blur-md focus:outline-none focus:ring-2 focus:ring-sky-400"
              aria-label="Game Mode Theme Skin"
            >
              {GAME_THEME_SKINS.map((s) => (
                <option key={s.id} value={s.id} className="bg-slate-900 text-slate-100">
                  {s.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={onToggleImmersion}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-slate-950/75 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: world.palette.primaryAccent }} />
              <span>{gameMode.immersionLevel === 'full' ? 'Full Immersion' : 'Lite Mode'}</span>
            </button>

            <button
              type="button"
              onClick={onTurnOff}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1.5 text-xs font-semibold text-rose-100 transition-colors hover:bg-rose-500/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
            >
              <Power className="h-3.5 w-3.5" />
              <span>Turn OFF</span>
            </button>
          </div>
        </div>

        {/* Asymmetric Hero Body: Left World Identity + Right Holographic Status Plate */}
        <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr] lg:items-end">
          <div className="space-y-2.5">
            <div className="flex items-center gap-3">
              {/* Original Geometric Rank Seal */}
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border bg-black/55 shadow-lg backdrop-blur-md"
                style={{
                  borderColor: world.palette.borderActive,
                  color: world.palette.primaryAccent,
                }}
              >
                <Swords className="h-6 w-6" />
              </div>
              <div>
                <div
                  className="font-mono text-[11px] font-bold tracking-widest"
                  style={{ color: world.palette.primaryAccent }}
                >
                  {skin.systemTag} • GAME MODE ON ({skin.name.toUpperCase()})
                </div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                  {skin.osTitle}
                </h2>
              </div>
            </div>

            <p className="max-w-xl text-xs sm:text-sm text-slate-200/85 leading-relaxed">
              {world.heroSubtitle}
            </p>

            {/* Compact Status Metadata Chips */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold tabular-nums"
                style={{
                  borderColor: world.palette.borderActive,
                  backgroundColor: `${world.palette.primaryAccent}22`,
                  color: '#F8FAFC',
                }}
              >
                <Crown className="h-3.5 w-3.5" style={{ color: world.palette.goldAccent }} />
                {rankCurrent.rank} • {rankCurrent.title}
              </span>
              <span className="rounded-lg border border-white/15 bg-black/45 px-2.5 py-1 text-xs font-semibold text-slate-200">
                [{equippedTitle}]
              </span>
            </div>
          </div>

          {/* Right: Layered Holographic Status Plate */}
          <div className={`${world.plateClassName} p-4 space-y-3`}>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono font-bold tracking-wider text-slate-300">
                PLAYER STATUS PLATE
              </span>
              <span className="font-bold tabular-nums text-white">Lv.{level}</span>
            </div>

            {/* EXP Progress */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-medium text-slate-200 tabular-nums">
                <span>Experience</span>
                <span>
                  {xp} / {xpCap} EXP ({xpPct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${xpPct}%`,
                    background: `linear-gradient(90deg, ${world.palette.primaryAccent}, ${world.palette.secondaryAccent})`,
                  }}
                />
              </div>
            </div>

            {/* Rank Progress */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] font-medium text-slate-200 tabular-nums">
                <span>Rank ({totalPomodoros} Pomodoros)</span>
                <span>
                  {rankNext
                    ? `${Math.max(0, rankNext.minPomodoros - totalPomodoros)} to ${rankNext.rank}`
                    : 'Max Tier'}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full transition-[width] duration-300"
                  style={{
                    width: `${rankProgressPct}%`,
                    backgroundColor: world.palette.goldAccent,
                  }}
                />
              </div>
            </div>

            {/* Currency & Legion Counters */}
            <div className="grid grid-cols-2 gap-2 pt-1 text-xs tabular-nums">
              <div className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  {skin.currencyLabel}
                </div>
                <div className="font-bold" style={{ color: world.palette.goldAccent }}>
                  {coins}
                </div>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">
                  {skin.allyPluralLabel}
                </div>
                <div className="font-bold text-slate-100">{soldiersCount}</div>
              </div>
            </div>
          </div>
        </div>

        {/* In-World Navigation Rail (horizontally scrollable on mobile, accessible tabs) */}
        <nav
          role="tablist"
          aria-label="World Sections"
          className="flex gap-1.5 overflow-x-auto pb-1 pt-1 -mx-1 px-1"
        >
          {TAB_ORDER.map((tabId) => {
            const selected = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => onSelectTab(tabId)}
                className={`cursor-pointer shrink-0 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  selected
                    ? 'text-white shadow-md'
                    : 'border-white/10 bg-black/35 text-slate-300 hover:border-white/25 hover:bg-white/10 hover:text-white'
                }`}
                style={
                  selected
                    ? {
                        borderColor: world.palette.borderActive,
                        backgroundColor: `${world.palette.primaryAccent}28`,
                      }
                    : undefined
                }
              >
                {skin.tabLabels[tabId]}
              </button>
            );
          })}
        </nav>
      </div>
    </section>
  );
};
