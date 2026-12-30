import React from 'react';
import { CheckCircle2, Flame, Shield, Swords, Trophy } from 'lucide-react';
import type {
  EvaluatedWeeklyDungeon,
  WeeklyDungeonRecord,
} from '../../../lib/fitness/weeklyDungeonEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface WeeklyDungeonViewProps {
  dungeon: EvaluatedWeeklyDungeon;
  history: WeeklyDungeonRecord[];
  accentColor: string;
  onEnterDungeon: () => void;
  onClaimReward: () => void;
}

export const WeeklyDungeonView: React.FC<WeeklyDungeonViewProps> = ({
  dungeon,
  history,
  accentColor,
  onEnterDungeon,
  onClaimReward,
}) => {
  const { record, objectives, completedObjectivesCount, totalObjectivesCount, overallProgressPct, statusBannerCopy } =
    dungeon;

  return (
    <div className="space-y-4 health-section-reveal">
      <ThemeCard className="p-5 space-y-4 border-[var(--ff-accent-border)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-[var(--ff-accent-text)]">
              {statusBannerCopy}
            </div>
            <h4 className="text-lg font-extrabold text-[var(--ff-text-primary)] flex items-center gap-2 mt-0.5">
              <Swords className="w-4 h-4 text-[var(--ff-accent-text)]" />
              <span>{record.title}</span>
            </h4>
            <p className="text-xs font-mono text-[var(--ff-text-muted)] mt-0.5">
              Week: {record.weekStart} → {record.weekEnd}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeBadge tone="info">{record.difficulty}</ThemeBadge>
            <ThemeBadge
              tone={
                record.status === 'COMPLETED'
                  ? 'success'
                  : record.status === 'ACTIVE'
                  ? 'info'
                  : 'neutral'
              }
            >
              {record.status}
            </ThemeBadge>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-mono text-[var(--ff-text-muted)]">
            <span>
              Objectives: {completedObjectivesCount}/{totalObjectivesCount}
            </span>
            <span>{overallProgressPct}%</span>
          </div>
          <div className="h-2.5 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
            <div
              className="h-full rounded-full health-progress-fill"
              style={{ width: `${overallProgressPct}%`, backgroundColor: accentColor }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {objectives.map((obj) => (
            <div
              key={obj.id}
              className={`p-3.5 rounded-xl border space-y-1.5 text-xs ${
                obj.completed
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                  {obj.completed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Flame className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
                  )}
                  {obj.title}
                </span>
                <span className="font-mono text-[11px] text-[var(--ff-accent-text)]">
                  {obj.progress}/{obj.target} {obj.unit}
                </span>
              </div>
              <p className="text-[11px] text-[var(--ff-text-muted)]">{obj.description}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--ff-border-color)] text-xs">
          <div className="flex items-center gap-2 text-[var(--ff-text-muted)]">
            <Trophy className="w-4 h-4 text-amber-400" />
            <span>
              Completion Reward:{' '}
              <strong className="text-[var(--ff-text-primary)]">
                +{record.rewardCoins} Gaming Tokens · +{record.rewardTickets} Boss Tickets
              </strong>
            </span>
          </div>
          <div className="flex gap-2">
            {record.status === 'AVAILABLE' && (
              <ThemeButton variant="primary" size="sm" onClick={onEnterDungeon}>
                Enter Weekly Dungeon
              </ThemeButton>
            )}
            {record.status === 'COMPLETED' && !record.rewardClaimed && (
              <ThemeButton variant="primary" size="sm" onClick={onClaimReward}>
                Claim Dungeon Reward
              </ThemeButton>
            )}
            {record.rewardClaimed && (
              <ThemeBadge tone="success">Reward Claimed</ThemeBadge>
            )}
          </div>
        </div>
      </ThemeCard>

      {history.length > 0 && (
        <ThemeCard className="p-4 space-y-2.5">
          <div className="text-xs font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-[var(--ff-accent-text)]" />
            <span>Dungeon Archive</span>
          </div>
          <div className="space-y-1.5 text-xs">
            {history.slice(0, 5).map((item) => (
              <div
                key={item.weekStart}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[var(--ff-surface-muted)]/40"
              >
                <span className="font-semibold">
                  {item.title} ({item.weekStart})
                </span>
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span>{item.difficulty}</span>
                  <ThemeBadge tone={item.status === 'COMPLETED' ? 'success' : 'neutral'}>
                    {item.status}
                  </ThemeBadge>
                </div>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}
    </div>
  );
};

export default WeeklyDungeonView;
