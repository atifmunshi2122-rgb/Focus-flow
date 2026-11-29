import React, { useMemo, useState } from 'react';
import { Flame, Play, Sparkles, Compass, GraduationCap, Coffee } from 'lucide-react';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';
import {
  computeNextBestActions,
  WORKSPACE_MODE_PRESETS,
  type WorkspaceModeId,
} from '../../lib/nextActionEngine.ts';
import { haptics } from '../../lib/haptics.ts';
import type { FocusSession, StudyExam, StudyRevision, Task } from '../../types/index.ts';
import type { NavTab } from '../../context/AppContext.tsx';

interface NextBestActionBarProps {
  tasks: Task[];
  exams: StudyExam[];
  revisions: StudyRevision[];
  sessions: FocusSession[];
  todayStr: string;
  onLaunchFocus: () => void;
  onNavigate: (tab: NavTab) => void;
  onApplyWorkspaceMode: (mode: WorkspaceModeId) => void;
}

const MODE_STORAGE_KEY = 'ff_workspace_mode_v1';

export const NextBestActionBar: React.FC<NextBestActionBarProps> = ({
  tasks,
  exams,
  revisions,
  sessions,
  todayStr,
  onLaunchFocus,
  onNavigate,
  onApplyWorkspaceMode,
}) => {
  const [activeMode, setActiveMode] = useState<WorkspaceModeId>(() => {
    try {
      const saved = localStorage.getItem(MODE_STORAGE_KEY) as WorkspaceModeId | null;
      if (saved && saved in WORKSPACE_MODE_PRESETS) return saved;
    } catch {
      // ignore storage errors
    }
    return 'normal';
  });

  const recommendation = useMemo(
    () =>
      computeNextBestActions({
        tasks,
        exams,
        revisions,
        sessions,
        todayStr,
        currentHour: new Date().getHours(),
      }),
    [tasks, exams, revisions, sessions, todayStr]
  );

  const handleModeClick = (mode: WorkspaceModeId) => {
    haptics.tap();
    setActiveMode(mode);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
    onApplyWorkspaceMode(mode);
  };

  const handleStartPrimary = () => {
    haptics.success();
    if (recommendation.primary.targetTab === 'focus') {
      onLaunchFocus();
    } else {
      onNavigate(recommendation.primary.targetTab);
    }
  };

  return (
    <ThemeCard className="p-3.5 sm:p-4 border-[var(--ff-accent-border)]">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        {/* Left: Deterministic Next Best Action */}
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border mt-0.5"
            style={{
              background: 'var(--ff-accent-soft)',
              borderColor: 'var(--ff-accent-border)',
              color: 'var(--ff-accent-text)',
            }}
          >
            <Compass className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--ff-accent-text)]">
                What To Do Now
              </span>
              <ThemeBadge
                tone={
                  recommendation.primary.urgency === 'high'
                    ? 'danger'
                    : recommendation.primary.urgency === 'medium'
                      ? 'warning'
                      : 'success'
                }
              >
                {recommendation.energyLabel}
              </ThemeBadge>
              <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                ~{recommendation.primary.recommendedMinutes}m
              </span>
            </div>
            <p className="text-sm font-bold text-[var(--ff-text-primary)] truncate mt-0.5">
              {recommendation.primary.title}
            </p>
            <p className="text-xs text-[var(--ff-text-muted)] truncate">
              {recommendation.primary.reason}
            </p>
          </div>
        </div>

        {/* Right: 1-Tap Action + 1-Click Workspace Modes */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="flex items-center gap-1 p-1 rounded-xl bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)]"
            role="group"
            aria-label="Workspace Mode"
          >
            {(
              [
                { id: 'normal' as const, label: 'Normal', icon: Sparkles },
                { id: 'exam_week' as const, label: 'Exam Week', icon: GraduationCap },
                { id: 'chill' as const, label: 'Chill', icon: Coffee },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const isAct = activeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleModeClick(m.id)}
                  title={WORKSPACE_MODE_PRESETS[m.id].tagline}
                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition-all whitespace-nowrap ${
                    isAct
                      ? 'bg-[var(--ff-accent)] text-[var(--ff-accent-contrast)] shadow-xs'
                      : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>

          <ThemeButton variant="primary" size="sm" onClick={handleStartPrimary}>
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Start Now</span>
          </ThemeButton>
        </div>
      </div>

      {/* Runner-up alternatives */}
      {recommendation.alternatives.length > 0 && (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--ff-border-color)]/60 flex flex-wrap items-center gap-2 text-[11px] text-[var(--ff-text-muted)]">
          <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider text-[10px]">
            <Flame className="w-3 h-3 text-amber-400" /> Next up:
          </span>
          {recommendation.alternatives.map((alt) => (
            <button
              key={alt.id}
              type="button"
              onClick={() => onNavigate(alt.targetTab)}
              className="px-2 py-0.5 rounded-md bg-[var(--ff-surface-subtle)] border border-[var(--ff-border-color)] text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)] hover:border-[var(--ff-accent-border)] transition-colors truncate max-w-[220px]"
            >
              {alt.title}
            </button>
          ))}
        </div>
      )}
    </ThemeCard>
  );
};
