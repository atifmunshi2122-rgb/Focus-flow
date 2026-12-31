import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Flame, Shield, Sparkles, Swords } from 'lucide-react';
import { ThemeBadge } from '../../ui/ThemePrimitives.tsx';
import { resolveRankAccentColor } from './SystemWindow.tsx';

interface HunterStatusHudProps {
  codename: string;
  rank: string;
  level: number;
  xp: number;
  levelXpTarget: number;
  selectedTitle: string;
  dailyCompletedCount: number;
  dailyTotalCount: number;
  dungeonStatus: string;
  consistencyStreak: number;
  evolutionName: string;
  evolutionAuraColor: string;
  evolutionBorderStyle: string;
  environmentName: string;
  equippedBonuses?: string[];
  availableCoins?: number;
}

export const HunterStatusHud: React.FC<HunterStatusHudProps> = ({
  codename,
  rank,
  level,
  xp,
  levelXpTarget,
  selectedTitle,
  dailyCompletedCount,
  dailyTotalCount,
  dungeonStatus,
  consistencyStreak,
  evolutionName,
  evolutionAuraColor,
  evolutionBorderStyle,
  environmentName,
  equippedBonuses = [],
  availableCoins,
}) => {
  const [expanded, setExpanded] = useState(false);
  const xpPct = Math.min(100, Math.round((xp / Math.max(1, levelXpTarget)) * 100));
  const rankAccent = resolveRankAccentColor(rank);

  return (
    <div
      className="sys-rankplate rounded-xl p-3 sm:p-3.5 transition-all"
      style={{
        border: evolutionBorderStyle,
        boxShadow: `0 0 18px ${evolutionAuraColor}22`,
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 relative z-[1]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="sys-rank-badge flex h-10 w-10 shrink-0 items-center justify-center text-sm font-black font-mono"
            style={{
              color: rankAccent,
              backgroundColor: 'rgba(7, 10, 18, 0.72)',
              border: `2px solid ${rankAccent}`,
              boxShadow: `0 0 16px -2px ${rankAccent}88`,
            }}
          >
            {rank}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--ff-text-primary)] truncate">
              <span>{codename}</span>
              <span className="text-[var(--ff-text-muted)] font-mono">· Lv.{level}</span>
            </div>
            <div className="text-[10px] font-mono text-[var(--ff-accent-text)] truncate">
              {selectedTitle} · {evolutionName}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {typeof availableCoins === 'number' && (
            <span className="font-mono font-bold text-[#e8b93f] px-2 py-0.5 rounded border border-[#e8b93f]/35 bg-[#e8b93f]/10">
              ◆ {availableCoins}
            </span>
          )}
          <ThemeBadge tone="success">
            <Flame className="w-3 h-3 mr-0.5 inline" />
            {consistencyStreak}d
          </ThemeBadge>
          <ThemeBadge tone="neutral">
            Quests {dailyCompletedCount}/{dailyTotalCount}
          </ThemeBadge>
          <ThemeBadge tone="info">
            <Swords className="w-3 h-3 mr-0.5 inline" />
            {dungeonStatus}
          </ThemeBadge>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse Hunter Status HUD' : 'Expand Hunter Status HUD'}
            className="rounded-lg border border-[var(--ff-border-color)] px-2 py-1 text-[10px] font-mono text-[var(--ff-text-muted)] hover:text-[var(--ff-text-primary)]"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {equippedBonuses.length > 0 && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 relative z-[1]">
          {equippedBonuses.map((bonus) => (
            <span
              key={bonus}
              className="font-mono text-[9.5px] px-2 py-0.5 rounded border border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
            >
              ✦ {bonus}
            </span>
          ))}
        </div>
      )}

      {expanded && (
        <div className="mt-3 pt-2.5 border-t border-[var(--ff-border-color)]/60 space-y-2 text-xs">
          <div className="flex justify-between text-[11px] font-mono text-[var(--ff-text-muted)]">
            <span>Canonical XP: {xp} / {levelXpTarget}</span>
            <span>{xpPct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${xpPct}%`, backgroundColor: evolutionAuraColor }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ff-text-muted)]">
            <span className="flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-[var(--ff-accent-text)]" />
              Evolution: <strong className="text-[var(--ff-text-primary)]">{evolutionName}</strong>
            </span>
            <span className="flex items-center gap-1">
              <Shield className="w-3 h-3 text-[var(--ff-accent-text)]" />
              Environment: <strong className="text-[var(--ff-text-primary)]">{environmentName}</strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
