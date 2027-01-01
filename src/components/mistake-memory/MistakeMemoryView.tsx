import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Brain,
  CheckCircle2,
  Plus,
  Repeat,
  RotateCcw,
  Settings,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  applyMistakeReview,
  captureMistakeEvent,
  computeMistakeAnalytics,
  loadMistakeMemoryStore,
  saveMistakeMemoryStore,
} from '../../lib/mistakeMemory/mistakeMemoryEngine.ts';
import {
  buildMistakeMissionSuggestions,
  computeMistakeAnalytics as computeDetailedMistakeAnalytics,
} from '../../lib/mistakeMemory/mistakeIntelligenceEngine.ts';
import type {
  MistakeClassification,
  MistakeMemoryStore,
  MistakeRecord,
  MistakeSourceModule,
  ReviewOutcome,
} from '../../types/mistakeMemory.ts';
import {
  autoCaptureMemoryEvent,
  hydratePersonalMemoryStore,
  savePersonalMemoryStoreAsync,
} from '../../features/personal-memory/engine/personalMemoryEngine.ts';
import {
  hydrateMistakeMemoryStoreAsync,
  saveMistakeMemoryStoreAsync,
} from '../../features/unifiedMemory/engine/memoryPersistenceCoordinator.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../ui/ThemePrimitives.tsx';

type MistakeTab = 'overview' | 'notes' | 'repeated' | 'review' | 'analytics' | 'settings';

export const MistakeMemoryView: React.FC = () => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [store, setStore] = useState<MistakeMemoryStore>(() => loadMistakeMemoryStore(uid));
  const [tab, setTab] = useState<MistakeTab>('overview');

  // Manual mistake entry form
  const [title, setTitle] = useState('');
  const [sourceModule, setSourceModule] = useState<MistakeSourceModule>('manual');
  const [classification, setClassification] = useState<MistakeClassification>('user_confirmed');
  const [topicName, setTopicName] = useState('');
  const [userAnswer, setUserAnswer] = useState('');
  const [correctAnswer, setCorrectAnswer] = useState('');
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [lessonDraft, setLessonDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [pendingMemoryRecord, setPendingMemoryRecord] = useState<{
    record: MistakeRecord;
    sourceModule: MistakeSourceModule;
    classification: MistakeClassification;
    fallbackEventId: string;
  } | null>(null);
  const submitInFlightRef = useRef(false);
  const draftEventIdRef = useRef<string | null>(null);
  const activeUidRef = useRef(uid);
  activeUidRef.current = uid;

  const resetDraftEventId = () => {
    draftEventIdRef.current = null;
  };

  useEffect(() => {
    let cancelled = false;
    setStore(loadMistakeMemoryStore(uid));
    void hydrateMistakeMemoryStoreAsync(uid).then((res) => {
      if (!cancelled && activeUidRef.current === uid) {
        setStore(res.store);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const persist = (next: MistakeMemoryStore) => {
    const reqUid = uid;
    const stamped: MistakeMemoryStore = {
      ...next,
      userId: reqUid,
      updatedAt: new Date().toISOString(),
    };
    setStore(stamped);
    saveMistakeMemoryStore(reqUid, stamped);
    void saveMistakeMemoryStoreAsync(reqUid, stamped, {
      priorityClass: 'essential',
      moduleId: 'mistake_memory_view',
    }).then((res) => {
      if (!res.ok && activeUidRef.current === reqUid) {
        showToast(res.error || 'Failed to persist Mistake Memory to IndexedDB', 'error');
      }
    });
  };

  const analytics = useMemo(
    () => computeMistakeAnalytics(store.records, todayStr),
    [store.records, todayStr]
  );

  const syncRecordToPersonalMemory = async (
    rec: MistakeRecord,
    mod: MistakeSourceModule,
    cls: MistakeClassification,
    fallbackEventId: string
  ) => {
    const memStore = await hydratePersonalMemoryStore(uid);
    const memCat =
      mod === 'study_revision' || mod === 'exam_simulator' || mod === 'study_quiz'
        ? 'Study Mistakes'
        : mod === 'tasks_planner'
        ? 'Repeated Task Misses'
        : 'Lessons Learned';
    const memRes = autoCaptureMemoryEvent(
      memStore,
      uid,
      {
        sourceEventId: rec.eventIds[rec.eventIds.length - 1] || fallbackEventId,
        dedupeKey: rec.compositeKey,
        title: rec.title,
        content: rec.correctAnswer
          ? `Correction: ${rec.correctAnswer}${rec.userAnswer ? ` (was: ${rec.userAnswer})` : ''}`
          : rec.reason || rec.title,
        category: memCat,
        observationKind: 'observed',
        topicId: rec.topicId,
        tags: [mod, cls],
      },
      todayStr
    );
    if (memRes.captured) {
      const saveRes = await savePersonalMemoryStoreAsync(uid, memRes.store);
      if (!saveRes.ok) {
        throw new Error(saveRes.error || 'Failed to persist synced Personal Memory.');
      }
    }
  };

  const handleRetryPersonalMemorySync = async () => {
    if (!pendingMemoryRecord || submitInFlightRef.current) return;
    submitInFlightRef.current = true;
    setSubmitting(true);
    setSyncError(null);
    try {
      await syncRecordToPersonalMemory(
        pendingMemoryRecord.record,
        pendingMemoryRecord.sourceModule,
        pendingMemoryRecord.classification,
        pendingMemoryRecord.fallbackEventId
      );
      setPendingMemoryRecord(null);
      showToast('Personal Memory synced successfully', 'success');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to sync with Personal Memory');
      showToast('Personal Memory sync failed again. Please retry.', 'error');
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitInFlightRef.current) return;
    if (!title.trim()) {
      showToast('Enter a mistake title', 'error');
      return;
    }

    submitInFlightRef.current = true;
    setSubmitting(true);
    setSyncError(null);

    try {
      const now = new Date().toISOString();
      if (!draftEventIdRef.current) {
        draftEventIdRef.current = `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      }
      const eventId = draftEventIdRef.current;

      const res = captureMistakeEvent(
        store,
        {
          eventId,
          userId: uid,
          sourceModule,
          sourceRecordId: `manual_${eventId}`,
          classification,
          evidenceLevel: 'user_confirmed',
          topicId: topicName.trim() ? topicName.trim().toLowerCase().replace(/\s+/g, '_') : undefined,
          topicName: topicName.trim() || undefined,
          title: title.trim(),
          userAnswer: userAnswer.trim() || undefined,
          correctAnswer: correctAnswer.trim() || undefined,
          occurredAt: now,
        },
        todayStr
      );

      if (res.action === 'ignored_duplicate') {
        showToast('Already recorded — duplicate submission ignored', 'info');
        return;
      }

      persist(res.store);

      if ((res.action === 'created' || res.action === 'repeated') && res.record) {
        try {
          await syncRecordToPersonalMemory(res.record, sourceModule, classification, now);
          setPendingMemoryRecord(null);
        } catch (err) {
          setPendingMemoryRecord({
            record: res.record,
            sourceModule,
            classification,
            fallbackEventId: now,
          });
          setSyncError(
            err instanceof Error ? err.message : 'Mistake saved locally, but Personal Memory sync failed.'
          );
          draftEventIdRef.current = null;
          setTitle('');
          setTopicName('');
          setUserAnswer('');
          setCorrectAnswer('');
          showToast('Mistake saved, but Personal Memory sync failed. Use Retry Sync.', 'error');
          return;
        }
      }

      draftEventIdRef.current = null;
      setTitle('');
      setTopicName('');
      setUserAnswer('');
      setCorrectAnswer('');
      showToast(
        res.action === 'repeated'
          ? 'Repeated mistake detected — occurrence count incremented!'
          : 'Mistake note created',
        'success'
      );
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleReview = (mistakeId: string, outcome: ReviewOutcome) => {
    persist(applyMistakeReview(store, mistakeId, outcome, todayStr));
    showToast(`Review recorded: ${outcome.replace(/_/g, ' ')}`, 'success');
  };

  const handleSaveLesson = (record: MistakeRecord) => {
    persist({
      ...store,
      records: store.records.map((r) =>
        r.id === record.id
          ? { ...r, lesson: lessonDraft.trim(), updatedAt: new Date().toISOString() }
          : r
      ),
    });
    setEditingLessonId(null);
    showToast('Lesson saved', 'success');
  };

  const dueRecords = store.records.filter(
    (r) => r.status !== 'archived' && r.status !== 'learned' && r.nextReviewAt && r.nextReviewAt <= todayStr
  );
  const repeatedRecords = store.records.filter(
    (r) => r.status !== 'archived' && (r.occurrenceCount >= 2 || r.status === 'repeated')
  );
  const intelAnalytics = useMemo(() => computeDetailedMistakeAnalytics(store), [store]);
  const practiceSuggestions = useMemo(
    () => buildMistakeMissionSuggestions({ store }),
    [store]
  );

  return (
    <div className="space-y-5">
      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-amber-500/15 text-amber-700 dark:text-amber-300">
              <Brain className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-[var(--ff-text-primary)]">Mistake Memory OS</h1>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Evidence-based mistake notes, repeated pattern detection &amp; spaced review · zero AI, zero system errors mixed in.
              </p>
            </div>
          </div>
          <ThemeBadge tone="info">{analytics.dueTodayCount} review(s) due</ThemeBadge>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Total Notes</div>
            <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">{analytics.total}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Repeated</div>
            <div className="text-lg font-mono font-bold text-amber-700 dark:text-amber-300">{analytics.repeatedCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Learned</div>
            <div className="text-lg font-mono font-bold text-emerald-700 dark:text-emerald-300">{analytics.learnedCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Missed Commitments</div>
            <div className="text-lg font-mono font-bold text-sky-700 dark:text-sky-300">{analytics.missedCommitmentsCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Reopened</div>
            <div className="text-lg font-mono font-bold text-rose-600 dark:text-rose-300">{intelAnalytics.recentlyReopened.length}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Improvement Rate</div>
            <div className="text-lg font-mono font-bold text-emerald-700 dark:text-emerald-300">{intelAnalytics.improvementRatePct}%</div>
          </div>
        </div>
        {practiceSuggestions.length > 0 && (
          <div className="rounded-xl border border-indigo-400/25 bg-indigo-500/8 px-3 py-2 text-xs text-[var(--ff-text-primary)]">
            <strong>Targeted Practice Suggestions:</strong>{' '}
            {practiceSuggestions.slice(0, 3).map((s) => s.title).join(' · ')}
          </div>
        )}
      </ThemeCard>

      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'overview', label: 'Record Mistake', icon: Plus },
            { id: 'notes', label: `Automatic Notes (${analytics.total})`, icon: Brain },
            { id: 'repeated', label: `Repeated (${analytics.repeatedCount})`, icon: Repeat },
            { id: 'review', label: `Review Center (${dueRecords.length})`, icon: RotateCcw },
            { id: 'analytics', label: 'Analytics', icon: BarChart3 },
            { id: 'settings', label: 'Capture & Privacy', icon: Settings },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <ThemeButton key={t.id} variant={tab === t.id ? 'primary' : 'secondary'} size="sm" onClick={() => setTab(t.id)}>
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </ThemeButton>
          );
        })}
      </div>

      {tab === 'overview' && (
        <ThemeCard className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
            Record a Mistake Note (Manual / User-Confirmed)
          </h3>
          <form onSubmit={handleAddManual} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            <ThemeInput
              placeholder="Title (e.g. Forgot base case in DFS) *"
              value={title}
              onChange={(e) => {
                resetDraftEventId();
                setTitle(e.target.value);
              }}
            />
            <select
              value={sourceModule}
              onChange={(e) => {
                resetDraftEventId();
                setSourceModule(e.target.value as MistakeSourceModule);
              }}
              className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="manual">Manual Entry</option>
              <option value="study_quiz">Study Quiz</option>
              <option value="exam_simulator">Exam Simulator</option>
              <option value="career_coding">Coding Attempt</option>
              <option value="tasks_planner">Task / Planner</option>
              <option value="finance_input">Finance Input</option>
            </select>
            <select
              value={classification}
              onChange={(e) => {
                resetDraftEventId();
                setClassification(e.target.value as MistakeClassification);
              }}
              className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="learning_mistake">Learning Mistake</option>
              <option value="missed_commitment">Missed Commitment</option>
              <option value="incorrect_input">Incorrect Input</option>
              <option value="user_confirmed">User Confirmed</option>
            </select>
            <ThemeInput
              placeholder="Topic Name (for repeat matching)"
              value={topicName}
              onChange={(e) => {
                resetDraftEventId();
                setTopicName(e.target.value);
              }}
            />
            <ThemeInput
              placeholder="Your Answer (optional)"
              value={userAnswer}
              onChange={(e) => {
                resetDraftEventId();
                setUserAnswer(e.target.value);
              }}
            />
            <ThemeInput
              placeholder="Correct Answer (optional)"
              value={correctAnswer}
              onChange={(e) => {
                resetDraftEventId();
                setCorrectAnswer(e.target.value);
              }}
            />
            <ThemeButton type="submit" variant="primary" size="sm" disabled={submitting}>
              <Plus className="w-4 h-4" /> {submitting ? 'Saving...' : 'Save Mistake Note'}
            </ThemeButton>
          </form>
          {syncError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
              <span>{syncError}</span>
              {pendingMemoryRecord && (
                <ThemeButton variant="secondary" size="sm" disabled={submitting} onClick={handleRetryPersonalMemorySync}>
                  <RotateCcw className="w-3.5 h-3.5" /> Retry Sync
                </ThemeButton>
              )}
            </div>
          )}
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            System/network errors are never logged as personal mistakes. Unknown causes remain explicitly marked &ldquo;Reason not recorded&rdquo;.
          </p>
        </ThemeCard>
      )}

      {(tab === 'notes' || tab === 'repeated') && (() => {
        const list = tab === 'repeated' ? repeatedRecords : store.records.filter((r) => r.status !== 'archived');
        return (
          <div className="space-y-3">
            {list.length === 0 ? (
              <ThemeCard className="p-8 text-center text-xs text-[var(--ff-text-muted)]">
                No {tab === 'repeated' ? 'repeated ' : ''}mistake records yet.
              </ThemeCard>
            ) : (
              list.map((r) => (
                <ThemeCard key={r.id} className="p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{r.title}</h4>
                      <div className="text-[11px] font-mono text-[var(--ff-text-muted)]">
                        {r.sourceModule.replace('_', ' ')} · {r.classification.replace('_', ' ')} · {r.occurrenceCount}x
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <ThemeBadge tone={r.status === 'learned' ? 'success' : r.occurrenceCount >= 2 ? 'warning' : 'info'}>
                        {r.status.replace('_', ' ')}
                      </ThemeBadge>
                      <button
                        type="button"
                        onClick={() => persist({ ...store, records: store.records.filter((x) => x.id !== r.id) })}
                        className="p-1.5 rounded-lg text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                        aria-label={`Delete ${r.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {(r.userAnswer || r.correctAnswer) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-lg bg-[var(--ff-surface-muted)]/40 font-mono text-[11px]">
                      <div>Your Answer: <span className="text-amber-700 dark:text-amber-300">{r.userAnswer || 'Not recorded'}</span></div>
                      <div>Correct Answer: <span className="text-emerald-700 dark:text-emerald-300">{r.correctAnswer || 'Not provided'}</span></div>
                    </div>
                  )}
                  <div className="text-[11px] text-[var(--ff-text-muted)]">Why: {r.reason}</div>
                  {editingLessonId === r.id ? (
                    <div className="flex gap-2">
                      <ThemeInput value={lessonDraft} onChange={(e) => setLessonDraft(e.target.value)} placeholder="Write your takeaway/lesson..." className="flex-1 h-8 text-xs" />
                      <ThemeButton variant="primary" size="sm" onClick={() => handleSaveLesson(r)}>Save</ThemeButton>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--ff-border-color)]/50">
                      <span className="text-[var(--ff-text-secondary)]">
                        <strong>Lesson:</strong> {r.lesson || 'Click edit to add your lesson'}
                      </span>
                      <ThemeButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditingLessonId(r.id);
                          setLessonDraft(r.lesson);
                        }}
                      >
                        Edit Lesson
                      </ThemeButton>
                    </div>
                  )}
                </ThemeCard>
              ))
            )}
          </div>
        );
      })()}

      {tab === 'review' && (
        <div className="space-y-3">
          {dueRecords.length === 0 ? (
            <ThemeCard className="p-8 text-center text-xs text-emerald-700 dark:text-emerald-300">
              All scheduled mistake reviews are caught up!
            </ThemeCard>
          ) : (
            dueRecords.map((r) => (
              <ThemeCard key={r.id} className="p-4 space-y-3 text-xs">
                <div>
                  <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{r.title}</h4>
                  <p className="text-[11px] text-[var(--ff-text-muted)]">
                    Interval: {r.reviewIntervalDays}d · Next due: {r.nextReviewAt}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <ThemeButton variant="secondary" size="sm" onClick={() => handleReview(r.id, 'still_incorrect')}>
                    Still Incorrect (1d)
                  </ThemeButton>
                  <ThemeButton variant="secondary" size="sm" onClick={() => handleReview(r.id, 'partially_understood')}>
                    Partially Understood
                  </ThemeButton>
                  <ThemeButton variant="primary" size="sm" onClick={() => handleReview(r.id, 'recalled_correctly')}>
                    Recalled Correctly
                  </ThemeButton>
                  <ThemeButton variant="ghost" size="sm" onClick={() => handleReview(r.id, 'marked_learned')}>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" /> Mark Learned
                  </ThemeButton>
                </div>
              </ThemeCard>
            ))
          )}
        </div>
      )}

      {tab === 'analytics' && (
        <ThemeCard className="p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Recorded Mistakes by Module</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {Object.entries(analytics.byModule).map(([mod, count]) => (
              <div key={mod} className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
                <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">{mod.replace('_', ' ')}</div>
                <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">{count}</div>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {tab === 'settings' && (
        <ThemeCard className="p-5 space-y-2.5 text-xs">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Capture &amp; Privacy Controls</h3>
          {(
            [
              ['captureStudyQuiz', 'Auto-capture Study Quiz mistakes'],
              ['captureExamSimulator', 'Auto-capture Exam Simulator mistakes'],
              ['captureCodingAttempts', 'Capture recorded coding attempts'],
              ['captureMissedCommitments', 'Track missed task commitments separately'],
              ['captureFinanceInput', 'Track repeated Finance input errors (opt-in)'],
              ['contextualPopupsEnabled', 'Enable smart contextual popups'],
              ['hiddenPreviewInNotifications', 'Hide mistake text in notification previews'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 cursor-pointer p-2 rounded-lg bg-[var(--ff-surface-muted)]/35">
              <input
                type="checkbox"
                checked={store.settings[key]}
                onChange={(e) =>
                  persist({
                    ...store,
                    settings: { ...store.settings, [key]: e.target.checked },
                  })
                }
              />
              <span>{label}</span>
            </label>
          ))}
        </ThemeCard>
      )}
    </div>
  );
};

export default MistakeMemoryView;
