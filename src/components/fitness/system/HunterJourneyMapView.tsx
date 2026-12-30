import React, { useMemo, useState } from 'react';
import { CheckCircle2, Compass, Lock, Sparkles, ArrowRight } from 'lucide-react';
import type {
  HunterJourneyEvaluation,
  JourneyMilestone,
} from '../../../lib/fitness/hunterJourneyEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../../ui/ThemePrimitives.tsx';

interface HunterJourneyMapViewProps {
  evaluation: HunterJourneyEvaluation;
  accentColor: string;
  onNavigateTab: (tab: JourneyMilestone['relatedTab']) => void;
}

export const HunterJourneyMapView: React.FC<HunterJourneyMapViewProps> = ({
  evaluation,
  accentColor,
  onNavigateTab,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(
    () => evaluation.currentMilestoneId || evaluation.milestones[0]?.id || null
  );

  const selected = useMemo(
    () =>
      evaluation.milestones.find((m) => m.id === selectedId) ||
      evaluation.milestones.find((m) => m.isCurrent) ||
      evaluation.milestones[0],
    [evaluation.milestones, selectedId]
  );

  const stages = useMemo(() => {
    const grouped = new Map<number, { title: string; items: JourneyMilestone[] }>();
    for (const m of evaluation.milestones) {
      const entry = grouped.get(m.stageNumber) || { title: m.stageTitle, items: [] };
      entry.items.push(m);
      grouped.set(m.stageNumber, entry);
    }
    return Array.from(grouped.entries()).sort((a, b) => a[0] - b[0]);
  }, [evaluation.milestones]);

  const progressPct = Math.round(
    (evaluation.completedCount / Math.max(1, evaluation.totalCount)) * 100
  );

  return (
    <div className="space-y-4 health-section-reveal">
      <ThemeCard className="p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--ff-accent-text)]">
              Hunter Journey Map · Verified Milestones
            </div>
            <h4 className="text-base font-extrabold text-[var(--ff-text-primary)] flex items-center gap-2">
              <Compass className="w-4 h-4 text-[var(--ff-accent-text)]" />
              <span>{evaluation.currentStageTitle}</span>
            </h4>
          </div>
          <ThemeBadge tone="info">
            {evaluation.completedCount}/{evaluation.totalCount} Milestones ({progressPct}%)
          </ThemeBadge>
        </div>
        <div className="h-2 rounded-full bg-[var(--ff-surface-muted)] overflow-hidden">
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${progressPct}%`, backgroundColor: accentColor }}
          />
        </div>
      </ThemeCard>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Connected Milestone Map */}
        <div className="lg:col-span-2 space-y-4">
          {stages.map(([stageNum, group]) => (
            <ThemeCard key={stageNum} className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[var(--ff-accent-text)]">
                  {group.title}
                </span>
                <span className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                  {group.items.filter((i) => i.completed).length}/{group.items.length}
                </span>
              </div>
              <div className="relative pl-5 space-y-2.5">
                <div
                  aria-hidden="true"
                  className="absolute left-2 top-2 bottom-2 w-0.5 rounded-full opacity-40"
                  style={{ backgroundColor: accentColor }}
                />
                {group.items.map((m) => {
                  const active = selected?.id === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setSelectedId(m.id)}
                      className={`relative w-full text-left p-3 rounded-xl border transition flex items-start justify-between gap-3 ${
                        active
                          ? 'border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]'
                          : 'border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 hover:bg-[var(--ff-surface-muted)]/60'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute -left-[17px] top-4 h-3 w-3 rounded-full border-2"
                        style={{
                          borderColor: m.completed || m.isCurrent ? accentColor : '#475569',
                          backgroundColor: m.completed ? accentColor : '#0b0e15',
                          boxShadow: m.completed || m.isCurrent ? `0 0 10px ${accentColor}` : undefined,
                        }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--ff-text-primary)]">
                          {m.completed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          ) : m.isCurrent ? (
                            <Sparkles className="w-3.5 h-3.5 text-[var(--ff-accent-text)] shrink-0" />
                          ) : (
                            <Lock className="w-3.5 h-3.5 text-[var(--ff-text-muted)] shrink-0" />
                          )}
                          <span className="truncate">{m.title}</span>
                        </div>
                        <p className="text-[11px] text-[var(--ff-text-muted)] mt-0.5">
                          {m.description}
                        </p>
                      </div>
                      <div className="shrink-0 text-right font-mono text-[10px] text-[var(--ff-text-muted)]">
                        <div>
                          {m.progressCurrent}/{m.progressTarget}
                        </div>
                        {m.completed && (
                          <div className="text-emerald-400">
                            {m.completedAt || 'Completed'}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </ThemeCard>
          ))}
        </div>

        {/* Selected Milestone Detail Panel */}
        <div>
          {selected && (
            <ThemeCard className="p-5 space-y-3 lg:sticky lg:top-4 border-[var(--ff-accent-border)]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-[var(--ff-accent-text)]">
                  {selected.stageTitle}
                </span>
                <ThemeBadge
                  tone={selected.completed ? 'success' : selected.isCurrent ? 'info' : 'neutral'}
                >
                  {selected.completed ? 'Completed' : selected.isCurrent ? 'Active' : 'Locked'}
                </ThemeBadge>
              </div>
              <h5 className="text-base font-extrabold text-[var(--ff-text-primary)]">
                {selected.title}
              </h5>
              <p className="text-xs text-[var(--ff-text-muted)]">{selected.description}</p>
              <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/50 border border-[var(--ff-border-color)] space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--ff-text-muted)]">Requirement</span>
                  <span className="font-semibold text-[var(--ff-text-primary)] text-right">
                    {selected.requirementText}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--ff-text-muted)]">Progress</span>
                  <span className="font-mono text-[var(--ff-accent-text)]">
                    {selected.progressCurrent}/{selected.progressTarget}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--ff-text-muted)]">Completed Date</span>
                  <span className="font-mono">
                    {selected.completed
                      ? selected.completedAt || 'Date not recorded'
                      : 'Not yet completed'}
                  </span>
                </div>
                {selected.rewardSummary && (
                  <div className="flex justify-between">
                    <span className="text-[var(--ff-text-muted)]">Reward</span>
                    <span className="text-emerald-400 font-medium text-right">
                      {selected.rewardSummary}
                    </span>
                  </div>
                )}
              </div>
              <ThemeButton
                variant="primary"
                size="sm"
                onClick={() => onNavigateTab(selected.relatedTab)}
              >
                <span>Open Related Section</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </ThemeButton>
            </ThemeCard>
          )}
        </div>
      </div>
    </div>
  );
};

export default HunterJourneyMapView;
