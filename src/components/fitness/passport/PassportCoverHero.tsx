import React from 'react';
import { Download, Printer, RefreshCw, ShieldCheck, Star } from 'lucide-react';
import type { ActivityStamp, ActivityStampDefinition } from '../../../types/fitnessPassport.ts';
import { STAMP_CATALOG } from '../../../lib/fitnessPassportEngine.ts';
import {
  formatPassportDate,
  getPassportCollectorTier,
  RARITY_VISUAL_SYSTEM,
} from './passportTheme.ts';
import { PassportCoverCrestSvg } from './stampArtworks.tsx';
import { PassportStampSvg } from './PassportStampSvg.tsx';
import { AnimatedNumber, AnimatedProgressBar } from '../../ui/MotionPrimitives.tsx';

interface PassportCoverHeroProps {
  ownerName: string;
  passportId: string;
  unlockedCount: number;
  completionPct: number;
  activitiesCount: number;
  latestStamp: ActivityStamp | null;
  favouriteStamps: ActivityStamp[];
  lastUpdatedAt: string;
  isSyncing?: boolean;
  onSync: () => void;
  onExport: () => void;
  onPrint: () => void;
  onSelectStamp: (def: ActivityStampDefinition) => void;
}

export const PassportCoverHero: React.FC<PassportCoverHeroProps> = ({
  ownerName,
  passportId,
  unlockedCount,
  completionPct,
  activitiesCount,
  latestStamp,
  favouriteStamps,
  lastUpdatedAt,
  isSyncing = false,
  onSync,
  onExport,
  onPrint,
  onSelectStamp,
}) => {
  const collectorTier = getPassportCollectorTier(unlockedCount);

  return (
    <section
      aria-label="Fitness Passport Cover"
      className="relative overflow-hidden rounded-3xl border border-amber-400/30 bg-[#080d19] text-slate-100 shadow-[0_22px_60px_-20px_rgba(0,0,0,0.72)]"
    >
      {/* Subtle embossed leather crosshatch texture */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]"
      >
        <defs>
          <pattern id="ff-passport-leather" width="12" height="12" patternUnits="userSpaceOnUse">
            <path d="M0 12 L12 0 M-3 3 L3 -3 M9 15 L15 9" stroke="#e2c77b" strokeWidth="0.6" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#ff-passport-leather)" />
      </svg>

      {/* Restrained luxury radial spotlight */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full opacity-25 blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(212,175,55,0.45), transparent 70%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -right-20 h-72 w-72 rounded-full opacity-20 blur-3xl"
        style={{ background: 'radial-gradient(circle, rgba(56,189,248,0.38), transparent 70%)' }}
      />

      {/* Recessed inner gold-foil stitched passport frame */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-2.5 sm:inset-3.5 rounded-[20px] border border-amber-300/20"
      />
      {/* Corner brass accents */}
      <span aria-hidden="true" className="pointer-events-none absolute top-3.5 left-3.5 w-4 h-4 border-t-2 border-l-2 border-amber-300/50 rounded-tl-md" />
      <span aria-hidden="true" className="pointer-events-none absolute top-3.5 right-3.5 w-4 h-4 border-t-2 border-r-2 border-amber-300/50 rounded-tr-md" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-3.5 left-3.5 w-4 h-4 border-b-2 border-l-2 border-amber-300/50 rounded-bl-md" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-3.5 right-3.5 w-4 h-4 border-b-2 border-r-2 border-amber-300/50 rounded-br-md" />

      <div className="relative z-10 p-5 sm:p-7 lg:p-8 space-y-6">
        {/* Top Row: Crest + Editorial Identity + Actions */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5 min-w-0">
            <div className="relative shrink-0 self-start sm:self-center">
              <div
                aria-hidden="true"
                className="absolute inset-0 rounded-full blur-xl opacity-30"
                style={{ background: 'radial-gradient(circle, #d4af37 0%, transparent 72%)' }}
              />
              <PassportCoverCrestSvg size={82} className="relative drop-shadow-[0_6px_16px_rgba(212,175,55,0.25)]" />
            </div>

            <div className="space-y-1.5 min-w-0">
              <div className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.26em] text-amber-300/90">
                <ShieldCheck className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>FocusFlow Athletic Federation</span>
              </div>

              <h2 className="text-2xl sm:text-3xl font-black tracking-[0.06em] text-transparent bg-clip-text bg-gradient-to-r from-amber-100 via-amber-200 to-amber-400">
                FITNESS PASSPORT
              </h2>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 pt-0.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-slate-400">Bearer</span>
                  <strong className="text-white font-semibold tracking-wide">
                    {ownerName || 'FocusFlow Explorer'}
                  </strong>
                </span>
                <span className="hidden sm:inline text-amber-400/40">•</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="text-[10px] uppercase tracking-[0.14em] text-slate-400">Passport No.</span>
                  <span className="font-mono text-amber-200 tracking-wider uppercase">{passportId}</span>
                </span>
                <span className="hidden sm:inline text-amber-400/40">•</span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-amber-400/10 border border-amber-300/25 text-[10px] font-bold uppercase tracking-[0.14em] text-amber-200">
                  {collectorTier.title}
                </span>
              </div>
            </div>
          </div>

          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={onSync}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-400/15 hover:bg-amber-400/25 text-amber-100 border border-amber-300/35 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-300/60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Sync Stamps</span>
            </button>
            <button
              type="button"
              onClick={onExport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/15 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-300/50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={onPrint}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 border border-white/10 transition-colors focus:outline-none focus:ring-2 focus:ring-amber-300/50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Collector Progress Ribbon */}
        <div className="p-3.5 sm:p-4 rounded-2xl bg-white/[0.035] border border-white/10 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-300/90">
                {collectorTier.editionLabel}
              </span>
              <span className="text-slate-500">·</span>
              <span className="text-slate-300 font-medium">
                {unlockedCount === 0
                  ? 'Begin your collection — log any walk, run, sport, or workout to earn your first seal'
                  : unlockedCount === STAMP_CATALOG.length
                  ? 'Complete Sovereign Collection — all 24 official passport stamps earned'
                  : `${STAMP_CATALOG.length - unlockedCount} official stamp${STAMP_CATALOG.length - unlockedCount === 1 ? '' : 's'} remaining to complete this folio`}
              </span>
            </div>
            <span className="font-mono font-bold text-amber-200 tabular-nums">
              <AnimatedNumber value={completionPct} format={(v) => `${Math.round(v)}%`} />
            </span>
          </div>
          <AnimatedProgressBar
            value={completionPct}
            max={100}
            heightClass="h-2"
            customColor="#d4af37"
            showShimmer={unlockedCount > 0}
            ariaLabel="Fitness Passport completion percentage"
          />
        </div>

        {/* Refined Collector KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-gradient-to-b from-white/[0.06] to-white/[0.02] border border-white/10">
            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              Stamps Collected
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-amber-200">
                <AnimatedNumber value={unlockedCount} />
              </span>
              <span className="text-xs font-mono text-slate-400">/ {STAMP_CATALOG.length}</span>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-gradient-to-b from-white/[0.06] to-white/[0.02] border border-white/10">
            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              Activities Logged
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-2xl font-mono font-bold tabular-nums text-sky-300">
                <AnimatedNumber value={activitiesCount} />
              </span>
              <span className="text-[11px] text-slate-400">entries</span>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-gradient-to-b from-white/[0.06] to-white/[0.02] border border-white/10">
            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
              Last Verified
            </div>
            <div className="mt-1.5 text-sm font-mono font-semibold text-emerald-300 truncate">
              {formatPassportDate(lastUpdatedAt)}
            </div>
          </div>

          <button
            type="button"
            disabled={!latestStamp}
            onClick={() => latestStamp && onSelectStamp(latestStamp)}
            className="p-3 rounded-2xl bg-gradient-to-b from-white/[0.06] to-white/[0.02] border border-white/10 hover:border-amber-300/35 transition-colors text-left flex items-center gap-3 disabled:cursor-default disabled:hover:border-white/10"
          >
            {latestStamp ? (
              <>
                <PassportStampSvg
                  stampId={latestStamp.stampId}
                  iconKey={latestStamp.iconKey}
                  category={latestStamp.category}
                  rarity={latestStamp.rarity}
                  unlocked
                  size={44}
                  showCode={false}
                />
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    Latest Seal
                  </div>
                  <div className="text-xs font-bold text-white truncate">{latestStamp.title}</div>
                  <div className="text-[10px] font-mono text-amber-200/80">
                    {formatPassportDate(latestStamp.unlockedAt)}
                  </div>
                </div>
              </>
            ) : (
              <div className="min-w-0 py-0.5">
                <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  Latest Seal
                </div>
                <div className="text-xs font-semibold text-slate-300 mt-1">
                  Awaiting first stamp
                </div>
              </div>
            )}
          </button>
        </div>

        {/* Favourite Showcase Shelf */}
        {favouriteStamps.length > 0 && (
          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300">
                <Star className="w-3.5 h-3.5 fill-current" />
                <span>Curated Showcase ({favouriteStamps.length}/6)</span>
              </div>
              <span className="text-[10px] text-slate-400">Click any seal to inspect</span>
            </div>
            <div className="flex flex-wrap gap-2.5">
              {favouriteStamps.map((stamp) => {
                const rTheme = RARITY_VISUAL_SYSTEM[stamp.rarity];
                return (
                  <button
                    key={stamp.stampId}
                    type="button"
                    onClick={() => onSelectStamp(stamp)}
                    className="group inline-flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border transition-colors focus:outline-none focus:ring-2 focus:ring-amber-300/60"
                    style={{ borderColor: rTheme.badgeBorder }}
                  >
                    <PassportStampSvg
                      stampId={stamp.stampId}
                      iconKey={stamp.iconKey}
                      category={stamp.category}
                      rarity={stamp.rarity}
                      unlocked
                      size={28}
                      showCode={false}
                    />
                    <span className="text-xs font-semibold text-slate-100 group-hover:text-amber-100">
                      {stamp.title}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
