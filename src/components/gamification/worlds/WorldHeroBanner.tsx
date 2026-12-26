import React, { useEffect, useRef, useState } from 'react';
import { Crown, Power, Sparkles } from 'lucide-react';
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
import type { UnifiedNextStageInfo } from '../../../features/gamification/unified/unifiedRpgViewModel.ts';
import { HunterRankArtwork } from '../HunterRankArtwork.tsx';

interface WorldHeroBannerProps {
  skin: GameThemeSkin;
  world: WorldPresentationAdapter;
  gameMode: GameModeSettings;
  rankCurrent: ThemeRankTier;
  artworkRankId?: string;
  rankNext?: ThemeRankTier | null;
  unifiedNextStage?: UnifiedNextStageInfo | null;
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

export const TAB_ORDER: readonly WorldTabId[] = [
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
  artworkRankId,
  rankNext = null,
  unifiedNextStage,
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
  const tabRefs = useRef<Partial<Record<WorldTabId, HTMLButtonElement | null>>>({});
  const [imgFailed, setImgFailed] = useState(false);
  const [ambientActive, setAmbientActive] = useState(true);

  useEffect(() => {
    setImgFailed(false);
  }, [world.heroAsset.src]);

  // Pause subtle ambient glow drift when offscreen or document hidden
  useEffect(() => {
    if (reducedMotion || gameMode.immersionLevel !== 'full' || world.worldId === 'minimal_rpg') {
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
  }, [reducedMotion, gameMode.immersionLevel, world.worldId]);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % TAB_ORDER.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = TAB_ORDER.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = TAB_ORDER[nextIdx];
      onSelectTab(targetTab);
      const btn = tabRefs.current[targetTab];
      if (btn) {
        btn.focus();
        btn.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', inline: 'nearest', block: 'nearest' });
      }
    }
  };

  const isMinimal = world.worldId === 'minimal_rpg';
  const isCyber = world.worldId === 'cyberpunk';
  const isSouls = world.worldId === 'soulsborne';
  const isJjk = world.worldId === 'jujutsu_kaisen';

  return (
    <section
      ref={heroRef}
      data-world-id={world.worldId}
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
          className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${
            isMinimal ? 'opacity-45' : 'opacity-85'
          }`}
          style={{ objectPosition: world.heroAsset.focalPoint }}
        />
      )}

      {/* Layer 2: Restrained Atmospheric Rim Light (pauses when hidden/offscreen) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${
          ambientActive ? 'opacity-90' : 'opacity-40'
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
              aria-label={`Switch immersion level, currently ${gameMode.immersionLevel}`}
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-slate-950/75 px-2.5 py-1.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: world.palette.primaryAccent }} />
              <span>{gameMode.immersionLevel === 'full' ? 'Full Immersion' : 'Lite Mode'}</span>
            </button>

            <button
              type="button"
              onClick={onTurnOff}
              aria-label="Turn Game Mode OFF"
              className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-rose-500/20 px-2.5 py-1.5 text-xs font-semibold text-rose-100 transition-colors hover:bg-rose-500/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
            >
              <Power className="h-3.5 w-3.5" />
              <span>Turn OFF</span>
            </button>
          </div>
        </div>

        {/* World-Distinct Hero Body Composition */}
        {isMinimal ? (
          /* Minimal RPG: Calm Mastery Journal Header */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
              <div className="flex items-center gap-3.5 min-w-0">
                <HunterRankArtwork
                  worldId={world.worldId}
                  rankId={artworkRankId ?? rankCurrent.rank}
                  size="sm"
                  variant="emblem"
                  isCurrent
                  priority
                  reducedMotion={reducedMotion}
                />
                <div className="min-w-0">
                  <h2 className="text-xl font-bold tracking-tight text-white">{skin.osTitle}</h2>
                  <p className="mt-0.5 text-xs text-slate-300">{world.heroSubtitle}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
                <span className="rounded-md border border-white/15 bg-black/35 px-2.5 py-1 text-slate-200">
                  Lv.{level} · {rankCurrent.rank} ({rankCurrent.title})
                </span>
                <span className="rounded-md border border-white/15 bg-black/35 px-2.5 py-1 text-slate-300">
                  [{equippedTitle}]
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
              <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                <div className="text-[10px] uppercase text-slate-400">Experience</div>
                <div className="font-bold text-white">{xp} / {xpCap} ({xpPct}%)</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                <div className="text-[10px] uppercase text-slate-400">Verified Pomodoros</div>
                <div className="font-bold text-white">{totalPomodoros}</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                <div className="text-[10px] uppercase text-slate-400">{skin.currencyLabel}</div>
                <div className="font-bold" style={{ color: world.palette.goldAccent }}>{coins}</div>
              </div>
              <div className="rounded-lg border border-white/10 bg-black/25 p-2.5">
                <div className="text-[10px] uppercase text-slate-400">{skin.allyPluralLabel}</div>
                <div className="font-bold text-white">{soldiersCount}</div>
              </div>
            </div>
          </div>
        ) : isCyber ? (
          /* Cyberpunk: Angular Netrunner Telemetry Rig */
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-y border-white/15 py-2 font-mono text-[11px]">
              <span style={{ color: world.palette.primaryAccent }}>
                [{skin.systemTag}] RIG::ACTIVE // {skin.osTitle.toUpperCase()}
              </span>
              <span className="text-slate-300 tabular-nums">
                TIER={rankCurrent.rank} | LV={level} | POMO={totalPomodoros} | {skin.currencyLabel.toUpperCase()}={coins}
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-3 text-xs font-mono tabular-nums">
              <div className={`${world.plateClassName} p-3 flex items-center gap-3`}>
                <HunterRankArtwork
                  worldId={world.worldId}
                  rankId={artworkRankId ?? rankCurrent.rank}
                  size="sm"
                  variant="card"
                  isCurrent
                  priority
                  reducedMotion={reducedMotion}
                />
                <div className="min-w-0 space-y-1">
                  <div className="text-[10px] text-slate-400">OPERATOR IDENTITY</div>
                  <div className="text-sm font-bold text-white truncate">{rankCurrent.rank}</div>
                  <div className="text-[11px] text-slate-200 truncate">{rankCurrent.title}</div>
                  <div className="text-[10px] truncate" style={{ color: world.palette.secondaryAccent }}>
                    CREST: [{equippedTitle}]
                  </div>
                </div>
              </div>
              <div className={`${world.plateClassName} p-3 space-y-1.5`}>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>XP BUFFER</span>
                  <span>{xpPct}%</span>
                </div>
                <div className="h-2 w-full bg-white/10">
                  <div
                    className="h-full transition-[width] duration-300"
                    style={{ width: `${xpPct}%`, backgroundColor: world.palette.primaryAccent }}
                  />
                </div>
                <div className="text-[11px] text-slate-300">{xp} / {xpCap} EXP</div>
              </div>
              <div className={`${world.plateClassName} p-3 space-y-1.5`}>
                <div className="flex justify-between text-[10px] text-slate-400">
                  <span>RANK PROMOTION</span>
                  <span>{rankProgressPct}%</span>
                </div>
                <div className="h-2 w-full bg-white/10">
                  <div
                    className="h-full transition-[width] duration-300"
                    style={{ width: `${rankProgressPct}%`, backgroundColor: world.palette.goldAccent }}
                  />
                </div>
                <div className="text-[11px] text-slate-300 truncate" title={unifiedNextStage?.requirementSummary}>
                  {unifiedNextStage
                    ? unifiedNextStage.shortBadgeText
                    : unifiedNextStage === null
                    ? 'MAX STAGE'
                    : rankNext
                    ? `Next: ${rankNext.rank}`
                    : 'MAX STAGE'}
                </div>
              </div>
            </div>
          </div>
        ) : isSouls ? (
          /* Soulsborne: Centered Sanctuary Chronicle Emblem */
          <div className="text-center space-y-3 max-w-2xl mx-auto">
            <div className="flex justify-center">
              <HunterRankArtwork
                worldId={world.worldId}
                rankId={artworkRankId ?? rankCurrent.rank}
                size="md"
                variant="showcase"
                isCurrent
                priority
                reducedMotion={reducedMotion}
              />
            </div>
            <div className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.2em]" style={{ color: world.palette.goldAccent }}>
              <Crown className="h-3.5 w-3.5" />
              <span>{rankCurrent.rank} • {rankCurrent.title.toUpperCase()}</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-wide text-white">
              {skin.osTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300">{world.heroSubtitle}</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 text-xs tabular-nums">
              <div className={`${world.plateClassName} px-3 py-2`}>
                <div className="text-[10px] text-slate-400 uppercase">Level</div>
                <div className="font-bold text-white">Lv.{level} ({xpPct}%)</div>
              </div>
              <div className={`${world.plateClassName} px-3 py-2`}>
                <div className="text-[10px] text-slate-400 uppercase">Embers</div>
                <div className="font-bold text-white">{totalPomodoros}p</div>
              </div>
              <div className={`${world.plateClassName} px-3 py-2`}>
                <div className="text-[10px] text-slate-400 uppercase">{skin.currencyLabel}</div>
                <div className="font-bold" style={{ color: world.palette.goldAccent }}>{coins}</div>
              </div>
              <div className={`${world.plateClassName} px-3 py-2`}>
                <div className="text-[10px] text-slate-400 uppercase">Title</div>
                <div className="font-bold truncate text-slate-100">{equippedTitle}</div>
              </div>
            </div>
          </div>
        ) : (
          /* Solo Leveling (Asymmetric Dossier) & Jujutsu Kaisen (Shrine Seal Split) */
          <div className={`grid gap-4 ${isJjk ? 'lg:grid-cols-2' : 'lg:grid-cols-[1.3fr_1fr]'} lg:items-end`}>
            <div className="space-y-2.5">
              <div className="flex items-center gap-3.5">
                <HunterRankArtwork
                  worldId={world.worldId}
                  rankId={artworkRankId ?? rankCurrent.rank}
                  size="md"
                  variant={isJjk ? 'badge' : 'emblem'}
                  isCurrent
                  priority
                  reducedMotion={reducedMotion}
                />
                <div className="min-w-0">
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

            <div className={`${world.plateClassName} p-4 space-y-3`}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-bold tracking-wider text-slate-300">
                  {isJjk ? 'CURSED GRADE SEAL' : 'PLAYER STATUS PLATE'}
                </span>
                <span className="font-bold tabular-nums text-white">Lv.{level}</span>
              </div>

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

              <div className="space-y-1">
                <div className="flex justify-between gap-2 text-[11px] font-medium text-slate-200 tabular-nums">
                  <span>Rank Promotion</span>
                  <span className="truncate" title={unifiedNextStage?.requirementSummary}>
                    {unifiedNextStage
                      ? unifiedNextStage.shortBadgeText
                      : unifiedNextStage === null
                      ? 'Max Stage'
                      : rankNext
                      ? `Next: ${rankNext.rank}`
                      : 'Max Stage'}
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
        )}

        {/* In-World Navigation Rail (Full ARIA tablist + Arrow/Home/End keyboard support) */}
        <nav
          role="tablist"
          aria-label="World Sections"
          className="flex gap-1.5 overflow-x-auto pb-1 pt-1 -mx-1 px-1"
        >
          {TAB_ORDER.map((tabId, idx) => {
            const selected = activeTab === tabId;
            return (
              <button
                key={tabId}
                ref={(el) => {
                  tabRefs.current[tabId] = el;
                }}
                id={`hunter-tab-${tabId}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`hunter-tabpanel-${tabId}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => onSelectTab(tabId)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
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
