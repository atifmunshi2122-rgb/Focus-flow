import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  GitCompare,
  Lightbulb,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import {
  loadUnifiedMemoryStore,
  saveUnifiedMemoryStore,
} from '../engine/memoryCoordinator.ts';
import {
  compareHistoricalPeriods,
  consolidateConfirmedLesson,
  deleteReflection,
  generateReflection,
  hasDailyReflectionForLocalDate,
  recallReflections,
  resolveLocalDayReflectionWindow,
  setReflectionPrivacy,
  toggleSaveReflection,
  verifyReflectionInsight,
} from '../engine/reflectiveMemoryEngine.ts';
import type {
  ReflectionKind,
  UnifiedMemoryStore,
} from '../types/memoryIntelligence.types.ts';

interface ReflectionCenterPanelProps {
  uid: string;
}

type ReflectionViewTab =
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'lessons'
  | 'comparisons'
  | 'confirmed'
  | 'pending'
  | 'saved';

export const ReflectionCenterPanel: React.FC<ReflectionCenterPanelProps> = ({ uid }) => {
  const { settings } = useApp();
  const userTimezone = settings?.timezone;
  const [store, setStore] = useState<UnifiedMemoryStore>(() => loadUnifiedMemoryStore(uid));
  const [tab, setTab] = useState<ReflectionViewTab>('daily');
  const [recallQuery, setRecallQuery] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonText, setLessonText] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadUnifiedMemoryStore(uid);
    setStore(loaded);
    setStatusMessage(null);

    // Honor `autoReflectionsEnabled`: generate today's local daily summary once on open if none exists yet
    const autoOn = loaded.reflectionPrivacy?.autoReflectionsEnabled ?? true;
    const hasVerifiedEvents = (loaded.episodic?.length ?? 0) > 0;
    if (autoOn && hasVerifiedEvents && (!loaded.userId || loaded.userId === uid)) {
      const { timezone, localDateKey, periodStartIso, periodEndIso } =
        resolveLocalDayReflectionWindow(new Date(), userTimezone);
      const hasTodayDaily = hasDailyReflectionForLocalDate(loaded, localDateKey, timezone);
      if (!hasTodayDaily) {
        const next = { ...loaded };
        const created = generateReflection(next, {
          kind: 'daily',
          periodStartIso,
          periodEndIso,
          isAutomatic: true,
        });
        if (created) {
          saveUnifiedMemoryStore(uid, next);
          setStore({ ...next });
        }
      }
    }
  }, [uid, userTimezone]);

  const commit = (next: UnifiedMemoryStore, msg?: string) => {
    if (next.userId && uid && next.userId !== uid) return;
    saveUnifiedMemoryStore(uid, next);
    setStore({ ...next });
    if (msg) setStatusMessage(msg);
  };

  const reflections = useMemo(
    () =>
      Object.values(store.reflections ?? {})
        .filter((r) => !r.deleted)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [store.reflections]
  );

  const lessons = useMemo(
    () => Object.values(store.personalLessons ?? {}).filter((l) => l.ownerId === uid),
    [store.personalLessons, uid]
  );

  const pendingInsights = useMemo(
    () =>
      reflections.flatMap((r) =>
        r.insights
          .filter((i) => i.status === 'pending')
          .map((i) => ({ reflectionId: r.reflectionId, insight: i }))
      ),
    [reflections]
  );

  const confirmedInsights = useMemo(
    () =>
      reflections.flatMap((r) =>
        r.insights
          .filter((i) => i.status === 'confirmed' || i.status === 'corrected')
          .map((i) => ({ reflectionId: r.reflectionId, insight: i }))
      ),
    [reflections]
  );

  const savedReflections = useMemo(
    () => reflections.filter((r) => r.saved),
    [reflections]
  );

  const weeklyComparison = useMemo(() => {
    const now = Date.now();
    const weekMs = 7 * 24 * 3600 * 1000;
    return compareHistoricalPeriods(store, {
      comparisonType: 'weekly',
      previousStartIso: new Date(now - 2 * weekMs).toISOString(),
      previousEndIso: new Date(now - weekMs).toISOString(),
      currentStartIso: new Date(now - weekMs).toISOString(),
      currentEndIso: new Date(now).toISOString(),
      previousLabel: 'Previous Week',
      currentLabel: 'Current Week',
    });
  }, [store]);

  const recallResult = useMemo(
    () => (recallQuery.trim() ? recallReflections(store, recallQuery) : null),
    [store, recallQuery]
  );

  const handleGenerate = (kind: ReflectionKind) => {
    const now = new Date();
    const days = kind === 'daily' ? 1 : kind === 'weekly' ? 7 : 30;
    const start = new Date(now.getTime() - days * 24 * 3600 * 1000).toISOString();
    const next = { ...store };
    const created = generateReflection(next, {
      kind,
      periodStartIso: start,
      periodEndIso: now.toISOString(),
      isAutomatic: false,
    });
    if (created) {
      commit(next, `Generated ${kind} reflection from verified memory.`);
    }
  };

  const handleAddLesson = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonTitle.trim() || !lessonText.trim()) return;
    const next = { ...store };
    const res = consolidateConfirmedLesson(next, {
      title: lessonTitle,
      lessonText,
      targets: ['personal', 'long_term'],
      supportingRefs: ['user_reflection_center'],
    });
    setLessonTitle('');
    setLessonText('');
    commit(
      next,
      res.duplicate
        ? 'Lesson already consolidated (duplicate prevented).'
        : 'Consolidated lesson into Personal & Long-Term Memory.'
    );
  };

  const autoEnabled = store.reflectionPrivacy?.autoReflectionsEnabled ?? true;

  const renderReflectionList = (kindFilter: ReflectionKind) => {
    const filtered = reflections.filter((r) => r.kind === kindFilter);
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[11px] text-slate-300">
            Showing {filtered.length} {kindFilter} reflection(s)
          </span>
          <button
            type="button"
            onClick={() => handleGenerate(kindFilter)}
            className="cursor-pointer rounded-lg bg-indigo-500 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-400"
          >
            Generate {kindFilter} Review
          </button>
        </div>

        {filtered.map((r) => (
          <div
            key={r.reflectionId}
            className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-2"
          >
            <div className="flex items-center justify-between">
              <div className="font-semibold text-white">{r.title}</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...store };
                    toggleSaveReflection(next, r.reflectionId, !r.saved);
                    commit(next, r.saved ? 'Removed from saved reflections.' : 'Saved reflection.');
                  }}
                  className="cursor-pointer text-amber-300 hover:text-amber-200"
                  title="Save reflection"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...store };
                    deleteReflection(next, r.reflectionId);
                    commit(next, 'Deleted reflection.');
                  }}
                  className="cursor-pointer text-slate-400 hover:text-rose-300"
                  title="Delete reflection"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {r.verifiedAchievements.length > 0 && (
              <div className="text-[11px] text-emerald-200">
                <strong>Achievements:</strong> {r.verifiedAchievements.join(' · ')}
              </div>
            )}
            {r.repeatedMistakes.length > 0 && (
              <div className="text-[11px] text-rose-200">
                <strong>Repeated Mistakes:</strong> {r.repeatedMistakes.join(' · ')}
              </div>
            )}
            {r.successfulStrategies.length > 0 && (
              <div className="text-[11px] text-cyan-200">
                <strong>Successful Strategies:</strong> {r.successfulStrategies.join(' · ')}
              </div>
            )}
            {r.unfinishedCommitments.length > 0 && (
              <div className="text-[11px] text-amber-200">
                <strong>Unfinished Commitments:</strong> {r.unfinishedCommitments.join(' · ')}
              </div>
            )}
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="text-slate-400">
            No {kindFilter} reflections yet. Click Generate to build one from verified memory.
          </p>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 rounded-2xl border border-white/12 bg-slate-950/85 p-4 text-xs text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-amber-300" />
          <h3 className="text-sm font-bold text-white">Reflection Center</h3>
        </div>
        <button
          type="button"
          onClick={() => {
            const next = { ...store };
            setReflectionPrivacy(next, { autoReflectionsEnabled: !autoEnabled });
            commit(next, !autoEnabled ? 'Automatic reflections enabled.' : 'Automatic reflections disabled.');
          }}
          className="cursor-pointer rounded-lg border border-white/15 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-200"
        >
          Auto Daily Summary (on open): {autoEnabled ? 'Enabled' : 'Paused'}
        </button>
      </div>

      {statusMessage && (
        <div className="rounded-lg border border-indigo-400/30 bg-indigo-500/10 px-3 py-1.5 text-[11px] text-indigo-100">
          {statusMessage}
        </div>
      )}

      {/* Natural Language Reflection Recall */}
      <div className="space-y-2 rounded-xl border border-white/10 bg-slate-900/60 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={recallQuery}
            onChange={(e) => setRecallQuery(e.target.value)}
            placeholder="Ask memory: e.g. What mistakes did I make? Which study method worked best?"
            className="w-full rounded-lg border border-white/12 bg-slate-950 pl-8 pr-3 py-1.5 text-xs text-white"
          />
        </div>
        {recallResult && (
          <div className="text-[11px] text-slate-200">
            <strong>{recallResult.answered ? 'Recall:' : 'No Evidence:'}</strong> {recallResult.summary}
          </div>
        )}
      </div>

      {/* 8 Reflection Center Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: 'daily', label: 'Daily Review' },
            { id: 'weekly', label: 'Weekly Review' },
            { id: 'monthly', label: 'Monthly Review' },
            { id: 'lessons', label: `Personal Lessons (${lessons.length})` },
            { id: 'comparisons', label: 'Historical Comparisons' },
            { id: 'confirmed', label: `Confirmed Insights (${confirmedInsights.length})` },
            { id: 'pending', label: `Pending Insights (${pendingInsights.length})` },
            { id: 'saved', label: `Saved Reflections (${savedReflections.length})` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-[10px] font-bold uppercase ${
              tab === t.id
                ? 'bg-indigo-500 text-white'
                : 'border border-white/10 bg-slate-900 text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'daily' && renderReflectionList('daily')}
      {tab === 'weekly' && renderReflectionList('weekly')}
      {tab === 'monthly' && renderReflectionList('monthly')}

      {tab === 'lessons' && (
        <div className="space-y-3">
          <form onSubmit={handleAddLesson} className="grid gap-2 md:grid-cols-3">
            <input
              value={lessonTitle}
              onChange={(e) => setLessonTitle(e.target.value)}
              placeholder="Lesson title..."
              className="rounded-lg border border-white/12 bg-slate-900 px-3 py-1.5 text-xs text-white"
            />
            <input
              value={lessonText}
              onChange={(e) => setLessonText(e.target.value)}
              placeholder="Confirmed personal lesson..."
              className="rounded-lg border border-white/12 bg-slate-900 px-3 py-1.5 text-xs text-white"
            />
            <button
              type="submit"
              className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Save & Consolidate Lesson
            </button>
          </form>
          {lessons.map((l) => (
            <div key={l.lessonId} className="rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2">
              <div className="flex items-center gap-1.5 font-semibold text-white">
                <Lightbulb className="h-3.5 w-3.5 text-amber-300" />
                <span>{l.title}</span>
              </div>
              <div className="text-[11px] text-slate-300">{l.lessonText}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'comparisons' && (
        <div className="rounded-xl border border-white/10 bg-slate-900/75 p-3 space-y-2">
          <div className="flex items-center gap-2 font-semibold text-white">
            <GitCompare className="h-4 w-4 text-cyan-300" />
            <span>
              {weeklyComparison.previousLabel} vs {weeklyComparison.currentLabel}
            </span>
          </div>
          {weeklyComparison.metrics.map((m) => (
            <div key={m.metricName} className="text-[11px] text-slate-200">
              <strong>{m.metricName}:</strong> {m.evidenceSummary}
            </div>
          ))}
          {weeklyComparison.insufficientEvidence && (
            <div className="text-[11px] text-amber-300">
              Insufficient evidence in one or both periods — no unsupported numeric gains shown.
            </div>
          )}
        </div>
      )}

      {tab === 'pending' && (
        <div className="space-y-2">
          {pendingInsights.map(({ reflectionId, insight }) => (
            <div
              key={insight.insightId}
              className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 p-3"
            >
              <div>
                <div className="font-semibold text-white">{insight.factStatement}</div>
                {insight.interpretation && (
                  <div className="text-[11px] text-slate-400">
                    Interpretation (correlation-only): {insight.interpretation}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...store };
                    verifyReflectionInsight(next, reflectionId, insight.insightId, 'confirm');
                    commit(next, 'Insight confirmed.');
                  }}
                  className="cursor-pointer rounded bg-emerald-600/80 px-2 py-1 text-[10px] text-white"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...store };
                    verifyReflectionInsight(next, reflectionId, insight.insightId, 'reject');
                    commit(next, 'Insight rejected.');
                  }}
                  className="cursor-pointer rounded bg-rose-600/80 px-2 py-1 text-[10px] text-white"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
          {pendingInsights.length === 0 && (
            <p className="text-slate-400">No pending insights awaiting verification.</p>
          )}
        </div>
      )}

      {tab === 'confirmed' && (
        <div className="space-y-2">
          {confirmedInsights.map(({ insight }) => (
            <div
              key={insight.insightId}
              className="flex items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-emerald-100"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
              <span>{insight.factStatement}</span>
            </div>
          ))}
          {confirmedInsights.length === 0 && (
            <p className="text-slate-400">No confirmed insights yet.</p>
          )}
        </div>
      )}

      {tab === 'saved' && (
        <div className="space-y-2">
          {savedReflections.map((r) => (
            <div
              key={r.reflectionId}
              className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2"
            >
              <span className="font-semibold text-white">{r.title}</span>
              <button
                type="button"
                onClick={() => {
                  const next = { ...store };
                  toggleSaveReflection(next, r.reflectionId, false);
                  commit(next, 'Removed from saved.');
                }}
                className="cursor-pointer text-slate-400 hover:text-rose-300"
              >
                <XCircle className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          {savedReflections.length === 0 && (
            <p className="text-slate-400">No saved reflections.</p>
          )}
        </div>
      )}
    </div>
  );
};

export default ReflectionCenterPanel;
