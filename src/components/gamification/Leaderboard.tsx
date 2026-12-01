import React, { useState } from 'react';
import { ArrowUpRight, Crown, Flame, Medal, Shield, Trophy, Zap } from 'lucide-react';
import { getLevelTitle } from '../../features/gamification/reward-config.ts';
import { VirusBadge, VirusModal } from './VirusPrimitives.tsx';
import { VIRUS_UI } from './virusTheme.ts';

export interface LeaderboardEntry {
  userId: string;
  displayName: string;
  avatarUrl?: string;
  level: number;
  totalXP: number;
  streak: number;
  rank: number;
}

interface LeaderboardProps {
  entries: LeaderboardEntry[];
  currentUserId: string;
  loading?: boolean;
  onLoadMore?: () => void;
  hasMore?: boolean;
  currentUserRank?: number | null;
}

const PODIUM_STYLES = {
  1: {
    orderClass: 'sm:order-2 sm:-translate-y-1.5',
    borderClass: 'border-amber-400/35 bg-[#182238]',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    avatarClass: 'bg-amber-400 text-[#0B1020]',
  },
  2: {
    orderClass: 'sm:order-1',
    borderClass: 'border-[#24324F] bg-[#121A2B]',
    badgeClass: 'bg-[#182238] text-[#F4F5FA] border-[#2B3A5A]',
    avatarClass: 'bg-[#929CB1] text-[#0B1020]',
  },
  3: {
    orderClass: 'sm:order-3',
    borderClass: 'border-[#24324F] bg-[#121A2B]',
    badgeClass: 'bg-amber-500/10 text-amber-200 border-amber-400/20',
    avatarClass: 'bg-amber-600 text-[#F4F5FA]',
  },
} as const;

export default function Leaderboard({
  entries,
  currentUserId,
  loading = false,
  onLoadMore,
  hasMore = false,
  currentUserRank = null,
}: LeaderboardProps) {
  const [previewPlayer, setPreviewPlayer] = useState<LeaderboardEntry | null>(null);

  if (loading && entries.length === 0) {
    return (
      <div className={`${VIRUS_UI.card} p-5 space-y-3`}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-xl bg-[#182238] animate-pulse" />
          ))}
        </div>
        <div className="space-y-2 pt-2">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-14 rounded-xl bg-[#182238]/70 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!loading && entries.length === 0) {
    return (
      <div className={`${VIRUS_UI.card} p-10 text-center space-y-2`}>
        <Trophy className="w-7 h-7 text-[#929CB1] mx-auto" />
        <p className="text-sm font-semibold text-[#F4F5FA]">No rankings yet</p>
        <p className="text-xs text-[#929CB1]">
          Complete focus sessions or join a study squad to appear on this leaderboard.
        </p>
      </div>
    );
  }

  const topThree = entries.slice(0, 3);
  const rest = entries.slice(3);
  const myIndex = entries.findIndex((e) => e.userId === currentUserId);
  const myEntry = myIndex >= 0 ? entries[myIndex] : null;
  const rankAbove = myIndex > 0 ? entries[myIndex - 1] : null;
  const xpGapToAbove =
    myEntry && rankAbove ? Math.max(0, rankAbove.totalXP - myEntry.totalXP) : null;
  const leaderXP = entries[0]?.totalXP || 1;

  return (
    <section
      aria-label="XP Leaderboard"
      className={`${VIRUS_UI.card} p-4 sm:p-5 space-y-5`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#F4F5FA] flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-400" />
            Study Champions
          </h2>
          <p className="text-xs text-[#929CB1]">
            Ranked by verified Study RPG XP · Tap any player to inspect profile
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {currentUserRank !== null && (
            <VirusBadge tone="accent">
              <span className="font-mono tabular-nums">Your Rank: #{currentUserRank}</span>
            </VirusBadge>
          )}
          {xpGapToAbove !== null && rankAbove && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/25">
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span className="font-mono tabular-nums">
                {xpGapToAbove.toLocaleString()} XP behind #{rankAbove.rank}
              </span>
            </span>
          )}
        </div>
      </header>

      {/* Top 3 Podium */}
      {topThree.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {topThree.map((entry) => {
            const podiumKey = (entry.rank === 1 || entry.rank === 2 || entry.rank === 3
              ? entry.rank
              : 3) as 1 | 2 | 3;
            const style = PODIUM_STYLES[podiumKey];
            const isCurrentUser = entry.userId === currentUserId;

            return (
              <button
                key={entry.userId}
                type="button"
                onClick={() => setPreviewPlayer(entry)}
                className={`cursor-pointer rounded-2xl p-4 border flex flex-col items-center text-center gap-2.5 transition-all hover:border-[#3A4D75] ${style.orderClass} ${style.borderClass} ${
                  isCurrentUser ? 'ring-1 ring-[var(--virus-accent,#9878FF)]' : ''
                }`}
              >
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${style.badgeClass}`}
                >
                  {entry.rank === 1 ? (
                    <Crown className="w-3 h-3" />
                  ) : (
                    <Medal className="w-3 h-3" />
                  )}
                  <span>#{entry.rank}</span>
                </span>

                <div
                  className={`w-11 h-11 rounded-full ${style.avatarClass} flex items-center justify-center font-bold text-sm overflow-hidden shrink-0`}
                >
                  {entry.avatarUrl ? (
                    <img
                      src={entry.avatarUrl}
                      alt={entry.displayName}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  ) : (
                    entry.displayName.charAt(0).toUpperCase()
                  )}
                </div>

                <div className="min-w-0 w-full">
                  <div className="text-sm font-semibold text-[#F4F5FA] truncate">
                    {entry.displayName}
                    {isCurrentUser && (
                      <span className="text-[var(--virus-accent-soft,#B8A0FF)]"> (You)</span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#929CB1] flex items-center justify-center gap-2 mt-0.5">
                    <span>Lv.{entry.level}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5 text-amber-400">
                      <Flame className="w-3 h-3" />
                      {entry.streak}d
                    </span>
                  </div>
                </div>

                <div className="w-full pt-2 border-t border-[#24324F]">
                  <div className="text-base font-bold font-mono tabular-nums text-[var(--virus-accent-soft,#B8A0FF)]">
                    {entry.totalXP.toLocaleString()}{' '}
                    <span className="text-[11px] text-[#929CB1]">XP</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Remaining Player Ranking List */}
      {rest.length > 0 && (
        <div className="space-y-2">
          {rest.map((entry) => {
            const isCurrentUser = entry.userId === currentUserId;
            const relPct = Math.max(
              4,
              Math.min(100, Math.round((entry.totalXP / Math.max(1, leaderXP)) * 100))
            );

            return (
              <button
                key={entry.userId}
                type="button"
                onClick={() => setPreviewPlayer(entry)}
                className={`cursor-pointer w-full text-left rounded-xl px-3.5 py-2.5 border flex items-center justify-between gap-3 transition-colors ${
                  isCurrentUser
                    ? 'bg-[var(--virus-accent-bg,rgba(152,120,255,0.14))] border-[var(--virus-accent-border,rgba(152,120,255,0.45))]'
                    : 'bg-[#182238] border-[#24324F] hover:border-[#2F4166]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="w-8 text-center font-mono text-xs font-semibold text-[#929CB1] shrink-0 tabular-nums">
                    #{entry.rank}
                  </span>

                  <div className="w-9 h-9 rounded-full bg-[#121A2B] border border-[#24324F] flex items-center justify-center text-xs font-bold text-[#F4F5FA] overflow-hidden shrink-0">
                    {entry.avatarUrl ? (
                      <img src={entry.avatarUrl} alt="" className="w-full h-full object-cover" loading="lazy" />
                    ) : (
                      entry.displayName.charAt(0).toUpperCase()
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-sm font-semibold text-[#F4F5FA] truncate">
                      {entry.displayName}
                      {isCurrentUser && (
                        <span className="text-[var(--virus-accent-soft,#B8A0FF)]"> (You)</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[11px] text-[#929CB1]">Lv.{entry.level}</span>
                      <span className="text-[11px] text-amber-400 inline-flex items-center gap-0.5">
                        <Flame className="w-3 h-3" /> {entry.streak}d
                      </span>
                      <div className="hidden sm:block flex-1 max-w-[140px] h-1 rounded-full bg-[#121A2B] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--virus-accent,#9878FF)]"
                          style={{ width: `${relPct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-sm font-bold font-mono tabular-nums text-[#F4F5FA]">
                    {entry.totalXP.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-[#929CB1] uppercase tracking-wider">XP</div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            disabled={loading}
            onClick={onLoadMore}
            className={`px-4 py-2 rounded-xl text-xs disabled:opacity-50 ${VIRUS_UI.subtleButton}`}
          >
            {loading ? 'Loading more...' : 'Load More Scholars'}
          </button>
        </div>
      )}

      {/* Player Profile Preview Modal */}
      <VirusModal
        open={Boolean(previewPlayer)}
        onClose={() => setPreviewPlayer(null)}
        title={previewPlayer?.displayName || 'Player Profile'}
        subtitle={
          previewPlayer
            ? `Rank #${previewPlayer.rank} · ${getLevelTitle(previewPlayer.level)}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {previewPlayer && (
          <div className="space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-[#182238] border border-[#24324F] flex items-center justify-center text-lg font-bold text-[var(--virus-accent-soft,#B8A0FF)] overflow-hidden shrink-0">
                {previewPlayer.avatarUrl ? (
                  <img
                    src={previewPlayer.avatarUrl}
                    alt={previewPlayer.displayName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  previewPlayer.displayName.charAt(0).toUpperCase()
                )}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#F4F5FA] truncate">
                  {previewPlayer.displayName}
                </div>
                <div className="mt-1 flex items-center gap-2 flex-wrap">
                  <VirusBadge tone="accent">
                    <Shield className="w-3 h-3" />
                    {getLevelTitle(previewPlayer.level)}
                  </VirusBadge>
                  <VirusBadge tone="neutral">Lv.{previewPlayer.level}</VirusBadge>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs">
              <div className={`${VIRUS_UI.elevated} p-3`}>
                <div className="text-[#929CB1] flex items-center gap-1">
                  <Trophy className="w-3 h-3 text-amber-400" /> Rank
                </div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#F4F5FA]">
                  #{previewPlayer.rank}
                </div>
              </div>
              <div className={`${VIRUS_UI.elevated} p-3`}>
                <div className="text-[#929CB1] flex items-center gap-1">
                  <Zap className="w-3 h-3 text-[var(--virus-accent-soft,#B8A0FF)]" /> XP
                </div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[var(--virus-accent-soft,#B8A0FF)]">
                  {previewPlayer.totalXP.toLocaleString()}
                </div>
              </div>
              <div className={`${VIRUS_UI.elevated} p-3`}>
                <div className="text-[#929CB1] flex items-center gap-1">
                  <Flame className="w-3 h-3 text-amber-400" /> Streak
                </div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#F4F5FA]">
                  {previewPlayer.streak}d
                </div>
              </div>
            </div>

            {myEntry && previewPlayer.userId !== currentUserId && (
              <div className={`${VIRUS_UI.elevated} p-3 text-xs text-[#929CB1]`}>
                {previewPlayer.totalXP > myEntry.totalXP ? (
                  <span>
                    <strong className="text-[#F4F5FA] font-mono tabular-nums">
                      {(previewPlayer.totalXP - myEntry.totalXP).toLocaleString()} XP
                    </strong>{' '}
                    ahead of your current total.
                  </span>
                ) : previewPlayer.totalXP < myEntry.totalXP ? (
                  <span>
                    You are{' '}
                    <strong className="text-emerald-400 font-mono tabular-nums">
                      {(myEntry.totalXP - previewPlayer.totalXP).toLocaleString()} XP
                    </strong>{' '}
                    ahead of this scholar.
                  </span>
                ) : (
                  <span>Tied with your current XP total.</span>
                )}
              </div>
            )}
          </div>
        )}
      </VirusModal>
    </section>
  );
}
