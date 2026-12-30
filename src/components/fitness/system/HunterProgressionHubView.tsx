import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  History,
  Lock,
  Search,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import type {
  AcademyPathway,
  HealthEnvironmentDef,
  HunterEvolutionStage,
  MissionHistoryItem,
  PersonalRecordItem,
} from '../../../lib/fitness/hunterEvolutionEngine.ts';
import { HEALTH_SYSTEM_ACHIEVEMENTS, type BossCompletionRecord } from '../../../lib/fitness/healthSystemEngine.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../ui/ThemePrimitives.tsx';

type ProgressionSubView = 'records' | 'history' | 'hall' | 'academy' | 'evolution';

interface HunterProgressionHubViewProps {
  personalRecords: PersonalRecordItem[];
  missionHistory: MissionHistoryItem[];
  academyPathways: AcademyPathway[];
  evolutionStages: HunterEvolutionStage[];
  selectedEvolutionId: string;
  onSelectEvolution: (id: string) => void;
  environments: HealthEnvironmentDef[];
  selectedEnvironmentId: string;
  onSelectEnvironment: (id: string) => void;
  hunterRank: string;
  hunterLevel: number;
  bossHistory: BossCompletionRecord[];
  unlockedAchievementIds: string[];
  featuredAchievementIds: string[];
  onToggleFeaturedAchievement: (id: string) => void;
  completedMilestonesCount: number;
  equippedTitleLabel: string;
  onNavigateTab: (tab: 'training' | 'boss') => void;
}

export const HunterProgressionHubView: React.FC<HunterProgressionHubViewProps> = ({
  personalRecords,
  missionHistory,
  academyPathways,
  evolutionStages,
  selectedEvolutionId,
  onSelectEvolution,
  environments,
  selectedEnvironmentId,
  onSelectEnvironment,
  hunterRank,
  hunterLevel,
  bossHistory,
  unlockedAchievementIds,
  featuredAchievementIds,
  onToggleFeaturedAchievement,
  completedMilestonesCount,
  equippedTitleLabel,
  onNavigateTab,
}) => {
  const [subView, setSubView] = useState<ProgressionSubView>('records');
  const [historySearch, setHistorySearch] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<string>('ALL');

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return missionHistory.filter((item) => {
      if (historyStatusFilter !== 'ALL' && item.status !== historyStatusFilter) return false;
      if (q && !item.title.toLowerCase().includes(q) && !item.category.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [missionHistory, historySearch, historyStatusFilter]);

  const unlockedSet = useMemo(() => new Set(unlockedAchievementIds), [unlockedAchievementIds]);

  return (
    <div className="space-y-4 health-section-reveal">
      <div className="flex flex-wrap gap-1.5">
        {[
          { id: 'records', label: 'Personal Records', icon: Trophy },
          { id: 'history', label: 'Mission History', icon: History },
          { id: 'hall', label: 'Hall of Hunters', icon: Award },
          { id: 'academy', label: 'Training Academy', icon: BookOpen },
          { id: 'evolution', label: 'Evolution & World', icon: Sparkles },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <ThemeButton
              key={tab.id}
              variant={subView === tab.id ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setSubView(tab.id as ProgressionSubView)}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </ThemeButton>
          );
        })}
      </div>

      {/* 1. PERSONAL RECORDS */}
      {subView === 'records' && (
        <ThemeCard className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--ff-accent-text)]">
                Verified Measurements Only
              </div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">Personal Records</h4>
            </div>
            <ThemeBadge tone="info">No Fabricated Records</ThemeBadge>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {personalRecords.map((pr) => (
              <div
                key={pr.id}
                className="p-3.5 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-muted)]/35 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ff-text-primary)]">{pr.label}</span>
                  <ThemeBadge tone={pr.value !== null ? 'success' : 'neutral'}>
                    {pr.measurementType}
                  </ThemeBadge>
                </div>
                <div className="text-lg font-mono font-bold text-[var(--ff-accent-text)]">
                  {pr.value !== null ? `${pr.value} ${pr.unit}` : 'No record yet'}
                </div>
                {pr.recordedAt && (
                  <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                    Recorded: {pr.recordedAt}
                  </div>
                )}
                {pr.note && (
                  <div className="text-[10px] text-[var(--ff-text-muted)]">{pr.note}</div>
                )}
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {/* 2. MISSION HISTORY */}
      {subView === 'history' && (
        <ThemeCard className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
              Mission History ({filteredHistory.length})
            </h4>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[var(--ff-text-muted)]" />
                <ThemeInput
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Search missions..."
                  className="pl-8 w-44"
                />
              </div>
              <select
                value={historyStatusFilter}
                onChange={(e) => setHistoryStatusFilter(e.target.value)}
                aria-label="Filter mission history by status"
                className="h-9 rounded-xl px-2 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
              >
                <option value="ALL">All Statuses</option>
                <option value="CLAIMED">Claimed</option>
                <option value="COMPLETED">Completed</option>
                <option value="EXPIRED">Expired</option>
                <option value="DISMISSED">Dismissed</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
            {filteredHistory.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[var(--ff-surface-muted)]/35 border border-[var(--ff-border-color)]"
              >
                <div>
                  <div className="font-semibold text-[var(--ff-text-primary)]">{item.title}</div>
                  <div className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                    {item.dateKey} · {item.category} · {item.source}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {item.rewardCoins !== null && (
                    <span className="font-mono text-[11px] text-amber-400">
                      +{item.rewardCoins} Tokens
                    </span>
                  )}
                  <ThemeBadge
                    tone={
                      item.status === 'CLAIMED' || item.status === 'COMPLETED'
                        ? 'success'
                        : 'neutral'
                    }
                  >
                    {item.status}
                  </ThemeBadge>
                </div>
              </div>
            ))}
            {filteredHistory.length === 0 && (
              <p className="text-xs text-[var(--ff-text-muted)]">
                No historical mission records match your current filter.
              </p>
            )}
          </div>
        </ThemeCard>
      )}

      {/* 3. HALL OF HUNTERS */}
      {subView === 'hall' && (
        <div className="space-y-4">
          <ThemeCard className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Highest Rank</div>
              <div className="text-lg font-mono font-bold text-[var(--ff-accent-text)]">
                Rank {hunterRank} (Lv.{hunterLevel})
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Boss Victories</div>
              <div className="text-lg font-mono font-bold">{bossHistory.length}</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Milestones</div>
              <div className="text-lg font-mono font-bold">{completedMilestonesCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40">
              <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Equipped Title</div>
              <div className="text-xs font-bold truncate mt-1">{equippedTitleLabel}</div>
            </div>
          </ThemeCard>

          <ThemeCard className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Achievement Highlights ({unlockedAchievementIds.length}/{HEALTH_SYSTEM_ACHIEVEMENTS.length})
              </h4>
              <span className="text-[11px] text-[var(--ff-text-muted)]">
                Pin up to 3 featured achievements ({featuredAchievementIds.length}/3)
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs max-h-72 overflow-y-auto">
              {HEALTH_SYSTEM_ACHIEVEMENTS.map((ach) => {
                const unlocked = unlockedSet.has(ach.id);
                const featured = featuredAchievementIds.includes(ach.id);
                return (
                  <div
                    key={ach.id}
                    className={`p-3 rounded-xl border flex items-start justify-between gap-2 ${
                      unlocked
                        ? 'border-[var(--ff-accent-border)] bg-[var(--ff-accent-soft)]'
                        : 'border-[var(--ff-border-color)] opacity-60'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-[var(--ff-text-primary)]">{ach.title}</div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">{ach.description}</div>
                    </div>
                    {unlocked && (
                      <button
                        type="button"
                        onClick={() => onToggleFeaturedAchievement(ach.id)}
                        aria-label={featured ? `Unpin ${ach.title}` : `Feature ${ach.title}`}
                        className={`p-1 rounded ${featured ? 'text-amber-400' : 'text-[var(--ff-text-muted)]'}`}
                      >
                        <Star className="w-4 h-4" fill={featured ? 'currentColor' : 'none'} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </ThemeCard>
        </div>
      )}

      {/* 4. TRAINING ACADEMY */}
      {subView === 'academy' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {academyPathways.map((path) => (
            <ThemeCard key={path.id} className="p-5 space-y-3 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{path.title}</h4>
                  <ThemeBadge tone={path.unlocked ? 'success' : 'neutral'}>
                    {path.unlocked ? 'Unlocked' : 'Locked'}
                  </ThemeBadge>
                </div>
                <p className="text-[11px] text-[var(--ff-text-muted)]">{path.subtitle}</p>
                <div className="text-[11px] font-mono text-[var(--ff-accent-text)]">
                  Prerequisites: {path.prerequisites}
                </div>
                <div className="text-[11px]">
                  <span className="text-[var(--ff-text-muted)]">Progress: </span>
                  <span className="font-mono font-bold">
                    {path.progressCurrent}/{path.progressTarget}
                  </span>
                </div>
                <ul className="space-y-1 text-[11px] text-[var(--ff-text-muted)]">
                  {path.routineNames.map((r) => (
                    <li key={r}>• Routine: {r}</li>
                  ))}
                </ul>
                <p className="text-[11px] text-emerald-400 font-medium">
                  Next: {path.recommendedNextStep}
                </p>
              </div>
              <ThemeButton
                variant={path.unlocked ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => onNavigateTab(path.id === 'advanced' ? 'boss' : 'training')}
              >
                {path.id === 'advanced' ? 'Open Boss Arena' : 'Open Training'}
              </ThemeButton>
            </ThemeCard>
          ))}
        </div>
      )}

      {/* 5. HUNTER EVOLUTION & ENVIRONMENT EVOLUTION */}
      {subView === 'evolution' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ThemeCard className="p-5 space-y-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--ff-accent-text)]">
                Cosmetic Visual Identity Only
              </div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Hunter Evolution Stages
              </h4>
            </div>
            <div className="space-y-2.5 text-xs">
              {evolutionStages.map((stage) => {
                const selected = selectedEvolutionId === stage.id;
                return (
                  <div
                    key={stage.id}
                    className="p-3 rounded-xl flex items-center justify-between gap-3"
                    style={{
                      border: stage.borderStyle,
                      backgroundColor: selected ? `${stage.auraColor}1a` : 'rgba(15, 21, 35, 0.5)',
                    }}
                  >
                    <div>
                      <div className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                        {stage.unlocked ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-[var(--ff-text-muted)]" />
                        )}
                        <span>
                          Stage {stage.stageNumber}: {stage.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">{stage.tagline}</div>
                      <div className="text-[10px] font-mono text-[var(--ff-accent-text)]">
                        {stage.requirementText}
                      </div>
                    </div>
                    <ThemeButton
                      variant={selected ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={!stage.unlocked || selected}
                      onClick={() => onSelectEvolution(stage.id)}
                    >
                      {selected ? 'Active' : stage.unlocked ? 'Equip' : 'Locked'}
                    </ThemeButton>
                  </div>
                );
              })}
            </div>
          </ThemeCard>

          <ThemeCard className="p-5 space-y-3">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-widest text-[var(--ff-accent-text)]">
                Scoped Cosmetic Atmosphere
              </div>
              <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">
                Environment Evolution
              </h4>
            </div>
            <div className="space-y-2.5 text-xs">
              {environments.map((env) => {
                const selected = selectedEnvironmentId === env.id;
                return (
                  <div
                    key={env.id}
                    className="p-3 rounded-xl border border-[var(--ff-border-color)] flex items-center justify-between gap-3"
                    style={{
                      backgroundColor: env.bgTint,
                      boxShadow: selected ? `0 0 18px ${env.glowColor}33` : undefined,
                    }}
                  >
                    <div>
                      <div className="font-bold text-[var(--ff-text-primary)] flex items-center gap-1.5">
                        {env.unlocked ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-[var(--ff-text-muted)]" />
                        )}
                        <span>{env.name}</span>
                      </div>
                      <div className="text-[11px] text-[var(--ff-text-muted)]">
                        {env.description}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--ff-accent-text)]">
                        {env.requirementText}
                      </div>
                    </div>
                    <ThemeButton
                      variant={selected ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={!env.unlocked || selected}
                      onClick={() => onSelectEnvironment(env.id)}
                    >
                      {selected ? 'Active' : env.unlocked ? 'Select' : 'Locked'}
                    </ThemeButton>
                  </div>
                );
              })}
            </div>
          </ThemeCard>
        </div>
      )}
    </div>
  );
};

export default HunterProgressionHubView;
