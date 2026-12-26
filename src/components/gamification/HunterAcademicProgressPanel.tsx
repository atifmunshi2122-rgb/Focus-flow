import React, { useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  Flame,
  GraduationCap,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import {
  HUNTER_ACADEMIC_REWARDS,
  type HunterSystemState,
} from '../../features/gamification/hunterSystemEngine.ts';
import {
  applyHistoricalAcademicImport,
  previewHistoricalAcademicImport,
  type HistoricalAcademicImportPreview,
} from '../../features/gamification/hunterAcademicImport.ts';
import { api } from '../../lib/api.ts';
import { clientDataCache } from '../../lib/dataCache.ts';
import { DEFAULT_TIMEZONE } from '../../lib/dateTime.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

export interface HunterAcademicProgressPanelProps {
  uid: string;
  hunter: HunterSystemState;
  timezone?: string;
  academicTrackingEnabled: boolean;
  gameModeEnabled: boolean;
  /** Optional server-authoritative Unified RPG Academic branch stats (replaces local-only zero counts). */
  unifiedAcademicStats?: {
    topicsMastered: number;
    revisionsCompleted: number;
    goalsCompleted: number;
    studySessionsCompleted: number;
  } | null;
  onToggleAcademicTracking?: (enabled: boolean) => void;
  onActivateGameMode?: () => void;
  onOpenStudyOs: () => void;
  onOpenStudyRpg: () => void;
  onImportComplete?: (nextState: HunterSystemState) => void;
}

interface ImportSummaryState {
  importedCount: number;
  skippedDuplicates: number;
  awardedXp: number;
  prevLevel: number;
  prevXp: number;
  nextLevel: number;
  nextXp: number;
  completed: boolean;
}

function formatMilestoneDate(iso?: string): string {
  if (!iso) return 'Date not recorded';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 'Date not recorded';
  return new Date(parsed).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export const HunterAcademicProgressPanel: React.FC<HunterAcademicProgressPanelProps> = ({
  uid,
  hunter,
  timezone = DEFAULT_TIMEZONE,
  academicTrackingEnabled,
  gameModeEnabled,
  unifiedAcademicStats = null,
  onToggleAcademicTracking,
  onActivateGameMode,
  onOpenStudyOs,
  onOpenStudyRpg,
  onImportComplete,
}) => {
  const academic = hunter.academic;
  const academicXp = academic?.academicXp ?? 0;
  const academicLevel = academic?.academicLevel ?? 1;
  const stepXp = HUNTER_ACADEMIC_REWARDS.academicLevelStepXp;
  const levelBaseXp = (academicLevel - 1) * stepXp;
  const xpInLevel = Math.max(0, academicXp - levelBaseXp);
  const progressPct = Math.min(100, Math.round((xpInLevel / stepXp) * 100));

  const useServerAcademicStats = unifiedAcademicStats !== null;
  const completedTopics = useServerAcademicStats
    ? unifiedAcademicStats.topicsMastered
    : (academic?.completedTopicsCount ?? 0);
  const completedRevisions = useServerAcademicStats
    ? unifiedAcademicStats.revisionsCompleted
    : (academic?.completedRevisionsCount ?? 0);
  const completedGoals = useServerAcademicStats
    ? unifiedAcademicStats.goalsCompleted
    : (academic?.completedGoalsCount ?? 0);
  const studySessions = useServerAcademicStats
    ? unifiedAcademicStats.studySessionsCompleted
    : (academic?.studySessionsCount ?? 0);
  const milestones = academic?.unlockedMilestones ?? [];

  const [importPreview, setImportPreview] = useState<HistoricalAcademicImportPreview | null>(null);
  const [importSummary, setImportSummary] = useState<ImportSummaryState | null>(null);
  const [refreshingTopics, setRefreshingTopics] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const cachedImportInfo = useMemo(() => {
    const cached = clientDataCache.getStudyTopics() || [];
    if (cached.length === 0) {
      return { totalCached: 0, eligibleCount: 0, completedCount: 0 };
    }
    const preview = previewHistoricalAcademicImport(uid, cached, timezone);
    return {
      totalCached: preview.totalTopicsReviewed,
      eligibleCount: preview.eligibleCount,
      completedCount: preview.completedTopicsCount,
    };
  }, [uid, timezone, hunter.academic?.completedTopicsCount, hunter.academic?.importCheckpoint?.importedAt, importSummary]);

  const allImported = cachedImportInfo.completedCount > 0 && cachedImportInfo.eligibleCount === 0;

  const handleOpenImportPreview = () => {
    setImportSummary(null);
    setRefreshError(null);
    const cachedTopics = clientDataCache.getStudyTopics() || [];
    const preview = previewHistoricalAcademicImport(uid, cachedTopics, timezone);
    setImportPreview(preview);
  };

  const handleRefreshTopicsFromSource = async () => {
    setRefreshingTopics(true);
    setRefreshError(null);
    try {
      const freshTopics = await api.getStudyTopics();
      const safeList = Array.isArray(freshTopics) ? freshTopics : [];
      clientDataCache.setStudyTopics(safeList);
      setImportPreview(previewHistoricalAcademicImport(uid, safeList, timezone));
    } catch (err) {
      setRefreshError(
        err instanceof Error ? err.message : 'Could not load Study OS topics. Check connection and retry.'
      );
    } finally {
      setRefreshingTopics(false);
    }
  };

  const handleConfirmImport = () => {
    const prevLevel = academicLevel;
    const prevXp = academicXp;
    const cachedTopics = clientDataCache.getStudyTopics() || [];
    const result = applyHistoricalAcademicImport(uid, cachedTopics, { timezone });
    setImportPreview(null);
    setImportSummary({
      importedCount: result.importedCount,
      skippedDuplicates: result.skippedAlreadyImportedCount,
      awardedXp: result.awardedAcademicXp,
      prevLevel,
      prevXp,
      nextLevel: result.state.academic?.academicLevel ?? prevLevel,
      nextXp: result.state.academic?.academicXp ?? prevXp,
      completed: result.completed,
    });
    onImportComplete?.(result.state);
  };

  return (
    <ThemeCard className={`p-5 sm:p-6 space-y-5 ${gameModeEnabled ? 'w-full' : 'max-w-4xl mx-auto'}`}>
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sky-500/15 text-sky-400">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold tracking-tight">Academic Branch &amp; Historical Archive</h2>
              <ThemeBadge tone={academicTrackingEnabled || gameModeEnabled ? 'info' : 'neutral'}>
                {gameModeEnabled
                  ? 'Unified Branch · Historical Archive'
                  : academicTrackingEnabled
                  ? 'Academic Tracking: ON'
                  : 'Academic Tracking: OFF'}
              </ThemeBadge>
            </div>
            <p className="mt-1 text-xs opacity-75">
              {gameModeEnabled
                ? 'Tracks verified Study OS contributions feeding your single Unified Character Rank. Legacy AXP is preserved strictly as a read-only archive.'
                : 'Tracks verified Study OS contributions while Combat Mode stays OFF. Active Level & XP are unified above.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!gameModeEnabled && onToggleAcademicTracking && (
            <button
              type="button"
              role="switch"
              aria-checked={academicTrackingEnabled}
              aria-label="Toggle Academic Tracking"
              onClick={() => onToggleAcademicTracking(!academicTrackingEnabled)}
              className={`cursor-pointer inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                academicTrackingEnabled
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                  : 'border-[var(--ff-border-color)] opacity-80 hover:opacity-100'
              }`}
            >
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  academicTrackingEnabled ? 'bg-sky-400' : 'bg-slate-400'
                }`}
              />
              {academicTrackingEnabled ? 'Tracking ON' : 'Tracking OFF'}
            </button>
          )}
          {!gameModeEnabled && onActivateGameMode && (
            <ThemeButton variant="secondary" onClick={onActivateGameMode}>
              <Sparkles className="h-3.5 w-3.5" /> Activate Game Mode
            </ThemeButton>
          )}
        </div>
      </div>

      {/* Academic Branch Contribution Summary (unified architecture: stats only, no competing Overall Level) */}
      <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-4 space-y-2.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-sky-400">
              Academic Branch Contribution
            </span>
            <span className="text-lg font-bold">{completedTopics} mastered topics</span>
          </div>
          <div className="text-xs opacity-80 font-mono">
            Read-only historical archive: Lv.{academicLevel} · {academicXp.toLocaleString()} legacy AXP
          </div>
        </div>
        <div
          className="h-2.5 w-full overflow-hidden rounded-full bg-slate-500/20"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Academic Branch Historical Archive Reference"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-400 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <p className="text-[11px] opacity-70">
          Read-only historical reference only — active Level, XP, and 21-stage Rank are governed exclusively by your Unified Character above. Stored locally for this account ({uid === 'usr_guest' ? 'Guest' : 'Signed-in UID'}).
        </p>
      </div>

      {/* Core Verified Academic Stats */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[var(--ff-border-color)] p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] opacity-70">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            Completed Topics
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums">{completedTopics}</div>
        </div>
        <div className="rounded-xl border border-[var(--ff-border-color)] p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] opacity-70">
            <RefreshCw className="h-3.5 w-3.5 text-sky-400" />
            Revisions
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums">{completedRevisions}</div>
        </div>
        <div className="rounded-xl border border-[var(--ff-border-color)] p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] opacity-70">
            <Target className="h-3.5 w-3.5 text-indigo-400" />
            Study Goals
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums">{completedGoals}</div>
        </div>
        <div className="rounded-xl border border-[var(--ff-border-color)] p-3.5">
          <div className="flex items-center gap-1.5 text-[11px] opacity-70">
            <Clock className="h-3.5 w-3.5 text-amber-400" />
            Study Sessions
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums">{studySessions}</div>
        </div>
      </div>

      {/* Academic Milestones */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider opacity-80">
            <Award className="h-3.5 w-3.5 text-sky-400" />
            Academic Milestones ({milestones.length})
          </h3>
          <span className="text-[11px] opacity-65">
            {useServerAcademicStats ? 'Server-synced branch stats · Verified sources only' : 'Local-first · Verified sources only'}
          </span>
        </div>

        {milestones.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--ff-border-color)] p-4 text-center text-xs opacity-70">
            No academic milestones unlocked yet. Complete a verified Study topic, revision, goal, or study session — or import your completed Study OS topics below.
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {milestones.slice(0, 8).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => (m.source === 'study_rpg' ? onOpenStudyRpg() : onOpenStudyOs())}
                className="cursor-pointer flex items-start gap-2.5 rounded-xl border border-[var(--ff-border-color)] p-3 text-left text-xs transition-colors hover:border-sky-400/40"
              >
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold truncate">{m.title}</div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] opacity-65">
                    <span>Source: {m.source === 'study_os' ? 'Study OS' : 'Study RPG'}</span>
                    <span>•</span>
                    <span>{formatMilestoneDate(m.unlockedAt)}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Historical Import Completion Summary */}
      {importSummary && (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs text-emerald-200 space-y-1.5">
          <div className="flex items-center justify-between gap-2 font-semibold">
            <span>
              {importSummary.completed ? 'Import Complete' : 'Partial Import Saved (Resumable)'}
            </span>
            <button
              type="button"
              onClick={() => setImportSummary(null)}
              aria-label="Dismiss import summary"
              className="cursor-pointer opacity-75 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
            <span>Imported: {importSummary.importedCount}</span>
            <span>Skipped duplicates: {importSummary.skippedDuplicates}</span>
            <span>Academic XP: +{importSummary.awardedXp}</span>
            <span>
              Lv.{importSummary.prevLevel} ({importSummary.prevXp}) → Lv.{importSummary.nextLevel} ({importSummary.nextXp})
            </span>
          </div>
          <p className="text-[11px] opacity-80">
            Combat XP, Rank, and Coins were not modified. Study RPG XP remains unchanged.
          </p>
        </div>
      )}

      {/* Navigation & Explicit Historical Import Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--ff-border-color)]">
        <div className="flex flex-wrap gap-2">
          <ThemeButton variant="secondary" onClick={onOpenStudyOs}>
            <BookOpen className="h-3.5 w-3.5" /> Open Study OS
          </ThemeButton>
          <ThemeButton variant="secondary" onClick={onOpenStudyRpg}>
            <Flame className="h-3.5 w-3.5" /> Open Study RPG
          </ThemeButton>
        </div>

        <ThemeButton
          variant={allImported ? 'secondary' : 'primary'}
          onClick={handleOpenImportPreview}
        >
          <Download className="h-3.5 w-3.5" />
          {allImported
            ? `All Eligible Imported (${cachedImportInfo.completedCount})`
            : cachedImportInfo.eligibleCount > 0
            ? `Import Completed Topics (${cachedImportInfo.eligibleCount} eligible)`
            : 'Import Completed Topics'}
        </ThemeButton>
      </div>

      {/* Explicit Historical Import Preview Modal */}
      {importPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Preview Historical Study Topic Import"
        >
          <div className="w-full max-w-lg rounded-2xl border border-sky-500/40 bg-slate-900/95 p-5 text-slate-100 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold">Import Historical Study Topics</h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  Updates Hunter Academic stats & XP only. Never modifies Combat XP, Study RPG XP, or queries Firestore.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="cursor-pointer rounded-lg p-1 text-slate-300 hover:bg-white/10"
                aria-label="Close import preview"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-1.5 rounded-xl border border-white/10 bg-white/5 p-3.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-300">Cached topics reviewed</span>
                <span className="font-mono font-semibold">{importPreview.totalTopicsReviewed}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">Genuinely completed</span>
                <span className="font-mono font-semibold">{importPreview.completedTopicsCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">Already imported / tracked (will skip)</span>
                <span className="font-mono font-semibold">{importPreview.alreadyImportedCount}</span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-1.5">
                <span className="text-sky-300 font-semibold">New eligible topics</span>
                <span className="font-mono font-bold text-sky-300">{importPreview.eligibleCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">With trustworthy completion dates</span>
                <span className="font-mono">{importPreview.withTrustworthyDatesCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-300">Missing completion dates</span>
                <span className="font-mono">{importPreview.withMissingDatesCount}</span>
              </div>
              <div className="flex justify-between border-t border-white/10 pt-1.5">
                <span className="text-emerald-300 font-semibold">Estimated Hunter Academic XP</span>
                <span className="font-mono font-bold text-emerald-300">
                  +{importPreview.expectedHunterAcademicXp} XP
                </span>
              </div>
            </div>

            {/* Topic-level preview */}
            {importPreview.eligibleItems.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Topic Preview ({Math.min(8, importPreview.eligibleItems.length)} of {importPreview.eligibleItems.length})
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1 rounded-xl border border-white/10 bg-black/25 p-2 text-[11px]">
                  {importPreview.eligibleItems.slice(0, 8).map((item) => (
                    <div
                      key={item.topicId}
                      className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 bg-white/[0.03]"
                    >
                      <span className="truncate text-slate-200">
                        {item.subjectCode ? `${item.subjectCode}: ` : ''}{item.title}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        {item.completedAt ? item.completedAt.slice(0, 10) : 'Date unavailable'}
                      </span>
                    </div>
                  ))}
                  {importPreview.eligibleItems.length > 8 && (
                    <div className="px-2 pt-1 text-[10px] text-slate-400">
                      +{importPreview.eligibleItems.length - 8} more completed topics
                    </div>
                  )}
                </div>
              </div>
            )}

            {importPreview.totalTopicsReviewed === 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-2 text-[11px] text-amber-200">
                <p>
                  No cached Study topics found yet. Click below to fetch your persisted Study OS topics directly before previewing.
                </p>
                <button
                  type="button"
                  disabled={refreshingTopics}
                  onClick={() => void handleRefreshTopicsFromSource()}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/20 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-500/30 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${refreshingTopics ? 'animate-spin' : ''}`} />
                  {refreshingTopics ? 'Loading Study OS topics…' : 'Refresh Topics from Study OS'}
                </button>
              </div>
            )}

            {refreshError && (
              <p className="text-[11px] text-rose-300">{refreshError}</p>
            )}

            {importPreview.withMissingDatesCount > 0 && (
              <p className="text-[11px] text-slate-300">
                Topics without a recorded completion timestamp will be imported without fabricating a date (&ldquo;Date not recorded&rdquo;).
              </p>
            )}

            <div className="flex justify-end gap-2">
              <ThemeButton variant="secondary" onClick={() => setImportPreview(null)}>
                Cancel
              </ThemeButton>
              <ThemeButton
                variant="primary"
                disabled={importPreview.eligibleCount === 0}
                onClick={handleConfirmImport}
              >
                Confirm Import ({importPreview.eligibleCount})
              </ThemeButton>
            </div>
          </div>
        </div>
      )}
    </ThemeCard>
  );
};
