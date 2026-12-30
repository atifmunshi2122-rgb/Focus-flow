import React from 'react';
import { ArrowRight, CheckCircle2, Sparkles, XCircle } from 'lucide-react';
import type { EvaluatedDynamicQuest } from '../../../lib/fitness/dynamicQuestEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface DynamicQuestBoardProps {
  quests: EvaluatedDynamicQuest[];
  onAccept: (questId: string) => void;
  onDismiss: (questId: string) => void;
  onClaim: (questId: string) => void;
  onNavigateTab: (tab: EvaluatedDynamicQuest['relatedTab']) => void;
}

export const DynamicQuestBoard: React.FC<DynamicQuestBoardProps> = ({
  quests,
  onAccept,
  onDismiss,
  onClaim,
  onNavigateTab,
}) => {
  const visible = quests.filter((q) => q.status !== 'DISMISSED');

  return (
    <ThemeCard className="p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--ff-accent-text)]">
            Adaptive Daily Directives · Deterministic Rules
          </div>
          <h4 className="text-sm font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[var(--ff-accent-text)]" />
            <span>Dynamic Quest Generator</span>
          </h4>
        </div>
        <ThemeBadge tone="info">
          {visible.filter((q) => q.status === 'CLAIMED').length}/{visible.length} Claimed
        </ThemeBadge>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
        {visible.map((q) => (
          <div
            key={q.id}
            className="health-interactive-card p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 space-y-2 flex flex-col justify-between"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[var(--ff-text-primary)]">{q.title}</span>
                <div className="flex items-center gap-1">
                  <ThemeBadge tone="neutral">{q.category}</ThemeBadge>
                  <ThemeBadge
                    tone={
                      q.difficulty === 'CHALLENGING'
                        ? 'warning'
                        : q.difficulty === 'NORMAL'
                        ? 'info'
                        : 'success'
                    }
                  >
                    {q.difficulty}
                  </ThemeBadge>
                </div>
              </div>
              <p className="text-[11px] text-[var(--ff-text-muted)]">{q.description}</p>
              <div className="text-[11px] font-mono text-[var(--ff-accent-text)]">
                {q.conditionText} · {q.progress}/{q.target}
              </div>
              <p className="text-[10px] text-[var(--ff-text-muted)] italic">Why: {q.reason}</p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)]/60">
              <span className="font-mono text-[11px] text-amber-400">
                +{q.rewardCoins} Tokens · {q.status}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {q.status === 'AVAILABLE' && (
                  <>
                    <ThemeButton variant="primary" size="sm" onClick={() => onAccept(q.id)}>
                      Accept
                    </ThemeButton>
                    <button
                      type="button"
                      onClick={() => onDismiss(q.id)}
                      aria-label={`Dismiss ${q.title}`}
                      className="text-[var(--ff-text-muted)] hover:text-rose-400 p-1"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                {(q.status === 'ACCEPTED' || q.status === 'IN_PROGRESS') && (
                  <ThemeButton
                    variant="secondary"
                    size="sm"
                    onClick={() => onNavigateTab(q.relatedTab)}
                  >
                    <span>Go</span>
                    <ArrowRight className="w-3 h-3" />
                  </ThemeButton>
                )}
                {q.status === 'COMPLETED' && (
                  <ThemeButton variant="primary" size="sm" onClick={() => onClaim(q.id)}>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Claim</span>
                  </ThemeButton>
                )}
                {q.status === 'CLAIMED' && <ThemeBadge tone="success">Claimed</ThemeBadge>}
              </div>
            </div>
          </div>
        ))}
      </div>
    </ThemeCard>
  );
};

export default DynamicQuestBoard;
