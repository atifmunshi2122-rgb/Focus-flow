import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BarChart3,
  BookmarkCheck,
  Download,
  GitBranch,
  History,
  Inbox,
  Lightbulb,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useApp } from '../../../context/AppContext.tsx';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../../lib/dateTime.ts';
import { loadMistakeMemoryStore } from '../../../lib/mistakeMemory/mistakeMemoryEngine.ts';
import {
  DEFAULT_MEMORY_CATEGORIES,
  addLessonMemory,
  addPersonalMemory,
  buildPersonalMemoryBackup,
  captureToInbox,
  computeMemoryInsights,
  deletePersonalMemory,
  detectMemoryConflict,
  hydratePersonalMemoryStore,
  loadPersonalMemoryStore,
  lookupContextMemories,
  markMemoryResolved,
  restorePersonalMemoryBackup,
  reviewPersonalMemory,
  savePersonalMemoryStoreAsync,
  snoozeMemoryReminder,
} from '../engine/personalMemoryEngine.ts';
import {
  estimatePersonalMemoryStorageBytes,
  PERSONAL_MEMORY_IDB_EVENT,
} from '../engine/personalMemoryIndexedDb.ts';
import type { MemoryImportance, PersonalMemoryStore } from '../types/personalMemory.ts';
import { ThemeBadge, ThemeButton, ThemeCard, ThemeInput } from '../../../components/ui/ThemePrimitives.tsx';
import { MemorySyncCenter } from './MemorySyncCenter.tsx';
import { ImportOlderMemoriesDialog } from './ImportOlderMemoriesDialog.tsx';
import { UnifiedMemoryLibraryView } from './UnifiedMemoryLibraryView.tsx';
import { MemoryCenterPanel, ReflectionCenterPanel } from '../../unifiedMemory/index.ts';

type MemoryTab =
  | 'overview'
  | 'intelligence'
  | 'reflections'
  | 'library'
  | 'unified'
  | 'inbox'
  | 'lessons'
  | 'context_map'
  | 'timeline'
  | 'review'
  | 'insights'
  | 'archive'
  | 'backup'
  | 'sync';

export const PersonalMemoryOSView: React.FC = () => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const todayStr = useMemo(
    () => getTodayDateString(settings?.timezone || DEFAULT_TIMEZONE),
    [settings?.timezone]
  );

  const [store, setStore] = useState<PersonalMemoryStore>(() => loadPersonalMemoryStore(uid));
  const [isHydrating, setIsHydrating] = useState(true);
  const [isRestoring, setIsRestoring] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingRetryStore, setPendingRetryStore] = useState<PersonalMemoryStore | null>(null);
  const [tab, setTab] = useState<MemoryTab>('overview');
  const [search, setSearch] = useState('');

  // Quick memory form
  const [memTitle, setMemTitle] = useState('');
  const [memContent, setMemContent] = useState('');
  const [memCat, setMemCat] = useState('Important Information');
  const [memTopic, setMemTopic] = useState('');
  const [memTags, setMemTags] = useState('');
  const [memKey, setMemKey] = useState('');
  const [memImportance, setMemImportance] = useState<MemoryImportance>('normal');

  // Inbox quick capture
  const [inbTitle, setInbTitle] = useState('');
  const [inbContent, setInbContent] = useState('');

  // Lesson form
  const [lesTitle, setLesTitle] = useState('');
  const [lesHappened, setLesHappened] = useState('');
  const [lesRemember, setLesRemember] = useState('');
  const [lesTopic, setLesTopic] = useState('');

  // Context lookup
  const [ctxTopic, setCtxTopic] = useState('');
  const [ctxTag, setCtxTag] = useState('');

  useEffect(() => {
    let cancelled = false;
    setIsHydrating(true);
    setSaveError(null);
    setPendingRetryStore(null);
    setStore(loadPersonalMemoryStore(uid));
    void hydratePersonalMemoryStore(uid)
      .then((hydrated) => {
        if (!cancelled) {
          setStore(hydrated);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsHydrating(false);
        }
      });
    const onExternalUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ uid?: string; store?: PersonalMemoryStore }>).detail;
      if (!cancelled && detail?.uid === uid && detail.store) {
        setStore(detail.store);
      }
    };
    window.addEventListener(PERSONAL_MEMORY_IDB_EVENT, onExternalUpdate);
    return () => {
      cancelled = true;
      window.removeEventListener(PERSONAL_MEMORY_IDB_EVENT, onExternalUpdate);
    };
  }, [uid]);

  const activeUidRef = useRef(uid);
  activeUidRef.current = uid;

  const persist = async (next: PersonalMemoryStore): Promise<boolean> => {
    if (isHydrating) {
      showToast('Still loading memories. Please wait a moment.', 'info');
      return false;
    }
    const requestUid = uid;
    setSaveError(null);
    setPendingRetryStore(null);
    const res = await savePersonalMemoryStoreAsync(requestUid, next);
    if (activeUidRef.current !== requestUid) {
      return false;
    }
    if (!res.ok) {
      setSaveError(res.error || 'Failed to save Personal Memory to IndexedDB.');
      setPendingRetryStore(next);
      showToast('Failed to save memory locally. Please retry.', 'error');
      return false;
    }
    setStore(res.store);
    return true;
  };

  const linkedMistakeCount = useMemo(
    () => loadMistakeMemoryStore(uid).records.filter((r) => r.status !== 'archived').length,
    [uid]
  );

  const insights = useMemo(() => computeMemoryInsights(store, todayStr), [store, todayStr]);
  const allCategories = useMemo(
    () => [...DEFAULT_MEMORY_CATEGORIES, ...store.customCategories],
    [store.customCategories]
  );

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isHydrating) {
      showToast('Still loading memories. Please wait a moment.', 'info');
      return;
    }
    if (!memTitle.trim() && !memContent.trim()) {
      showToast('Enter a memory title or content', 'error');
      return;
    }
    const conflict = detectMemoryConflict(store.memories, {
      title: memTitle,
      content: memContent,
      conflictKey: memKey || undefined,
    });
    if (conflict.kind !== 'none' && conflict.existing) {
      showToast(
        conflict.kind === 'exact_duplicate'
          ? `Exact duplicate of "${conflict.existing.title}" detected`
          : `Conflict key matches "${conflict.existing.title}" — keeping both safely`,
        'info'
      );
    }
    const res = addPersonalMemory(
      store,
      uid,
      {
        title: memTitle,
        content: memContent,
        category: memCat,
        topicId: memTopic || undefined,
        tags: memTags.split(','),
        conflictKey: memKey || undefined,
        importance: memImportance,
      },
      todayStr
    );
    const saved = await persist(res.store);
    if (!saved) return;
    setMemTitle('');
    setMemContent('');
    setMemTopic('');
    setMemTags('');
    setMemKey('');
    showToast('Memory saved locally (0 Firestore writes)', 'success');
  };

  const handleInboxCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isHydrating) return;
    if (!inbTitle.trim() && !inbContent.trim()) return;
    const res = captureToInbox(store, uid, { title: inbTitle, content: inbContent });
    const saved = await persist(res.store);
    if (!saved) return;
    setInbTitle('');
    setInbContent('');
    showToast(
      res.isDuplicate ? 'Saved to Inbox (duplicate warning)' : 'Captured to Memory Inbox',
      res.isDuplicate ? 'info' : 'success'
    );
  };

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isHydrating) return;
    if (!lesTitle.trim() || !lesRemember.trim()) {
      showToast('Enter a lesson title and what to remember', 'error');
      return;
    }
    const res = addLessonMemory(store, uid, {
      title: lesTitle,
      whatHappened: lesHappened,
      whatIShouldRemember: lesRemember,
      topicId: lesTopic || undefined,
    });
    const saved = await persist(res.store);
    if (!saved) return;
    setLesTitle('');
    setLesHappened('');
    setLesRemember('');
    setLesTopic('');
    showToast('Lesson saved locally', 'success');
  };

  const handleExport = () => {
    const payload = buildPersonalMemoryBackup(store);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `FocusFlow_Personal_Memory_Backup_${todayStr}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    persist({ ...store, lastBackupAt: new Date().toISOString() });
    showToast('Local JSON backup downloaded', 'success');
  };

  const handleRestore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || isRestoring) return;
    setIsRestoring(true);
    try {
      const reqUid = uid;
      const json = JSON.parse(await file.text());
      if (activeUidRef.current !== reqUid) return;
      const res = restorePersonalMemoryBackup(store, reqUid, json);
      if (!res.ok) {
        showToast(res.error, 'error');
        return;
      }
      const saved = await persist(res.store);
      if (!saved) return;
      showToast(
        `Restored +${res.addedMemories} memories, +${res.addedLessons} lessons (${res.skippedDuplicates} duplicates skipped)`,
        'success'
      );
    } catch {
      showToast('Invalid JSON backup file', 'error');
    } finally {
      setIsRestoring(false);
    }
  };

  const q = search.trim().toLowerCase();
  const visibleMemories = store.memories.filter((m) => {
    if (m.archived) return false;
    if (!q) return true;
    return `${m.title} ${m.content} ${m.category} ${m.tags.join(' ')}`.toLowerCase().includes(q);
  });
  const dueMemories = store.memories.filter(
    (m) => !m.archived && m.status !== 'learned' && m.nextReviewAt && m.nextReviewAt <= todayStr
  );
  const contextResults = lookupContextMemories(store, {
    topicId: ctxTopic.trim() || undefined,
    tag: ctxTag.trim() || undefined,
  });

  const storageBytes = estimatePersonalMemoryStorageBytes(store);
  const nowIso = new Date().toISOString();
  const activeReminder = store.settings.personalMemoryReminders
    ? store.memories.find(
        (m) =>
          !m.archived &&
          !m.resolved &&
          (m.occurrenceCount || 0) >= 2 &&
          (!m.dismissedUntil || m.dismissedUntil <= nowIso)
      ) ?? null
    : null;

  return (
    <div className="space-y-5">
      {isHydrating && (
        <div className="p-3 rounded-xl border border-indigo-400/30 bg-indigo-500/10 text-xs text-indigo-200">
          Loading local Personal Memory database...
        </div>
      )}
      {saveError && (
        <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <span>Save failed: {saveError}</span>
          {pendingRetryStore && (
            <ThemeButton
              size="sm"
              variant="danger"
              onClick={() => void persist(pendingRetryStore)}
            >
              Retry Save
            </ThemeButton>
          )}
        </div>
      )}
      {activeReminder && (
        <ThemeCard className="p-4 border-amber-400/50 bg-amber-500/5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-amber-800 dark:text-amber-200">
              Recurring Pattern Reminder ({activeReminder.occurrenceCount}x): {activeReminder.title}
            </div>
            <ThemeBadge tone="warning">{activeReminder.category}</ThemeBadge>
          </div>
          <p className="text-[var(--ff-text-secondary)]">{activeReminder.content}</p>
          <div className="flex flex-wrap gap-2">
            <ThemeButton
              size="sm"
              variant="primary"
              onClick={() => {
                persist(markMemoryResolved(store, uid, activeReminder.id));
                showToast('Marked as resolved', 'success');
              }}
            >
              Mark Resolved
            </ThemeButton>
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() => persist(snoozeMemoryReminder(store, activeReminder.id, 24))}
            >
              Remind Later (24h)
            </ThemeButton>
            <ThemeButton
              size="sm"
              variant="ghost"
              onClick={() => persist(snoozeMemoryReminder(store, activeReminder.id, 24 * 365))}
            >
              Dismiss
            </ThemeButton>
          </div>
        </ThemeCard>
      )}

      <ThemeCard className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-violet-500/15 text-violet-700 dark:text-violet-300">
              <BookmarkCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-[var(--ff-text-primary)]">Personal Memory OS</h1>
              <p className="text-xs text-[var(--ff-text-muted)]">
                IndexedDB Local-First Memories · {(storageBytes / 1024).toFixed(1)} KB used · Firebase Spark (0 reads/writes).
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ImportOlderMemoriesDialog store={store} onStoreUpdated={persist} />
            <ThemeButton
              size="sm"
              variant={store.settings.automaticMemoryEnabled ? 'primary' : 'secondary'}
              onClick={() =>
                persist({
                  ...store,
                  settings: {
                    ...store.settings,
                    automaticMemoryEnabled: !store.settings.automaticMemoryEnabled,
                  },
                })
              }
            >
              Automatic Memory: {store.settings.automaticMemoryEnabled ? 'ON' : 'OFF'}
            </ThemeButton>
            <ThemeBadge tone="success">IndexedDB · Zero AI</ThemeBadge>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Memories</div>
            <div className="text-lg font-mono font-bold text-[var(--ff-text-primary)]">{insights.totalMemories}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Lessons</div>
            <div className="text-lg font-mono font-bold text-indigo-700 dark:text-indigo-300">{insights.totalLessons}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Mistakes (Linked)</div>
            <div className="text-lg font-mono font-bold text-amber-700 dark:text-amber-300">{linkedMistakeCount}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Inbox</div>
            <div className="text-lg font-mono font-bold text-sky-700 dark:text-sky-300">{insights.inboxPending}</div>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ff-surface-muted)]/40 border border-[var(--ff-border-color)]">
            <div className="text-[10px] uppercase text-[var(--ff-text-muted)]">Due Reviews</div>
            <div className="text-lg font-mono font-bold text-emerald-700 dark:text-emerald-300">{insights.dueToday}</div>
          </div>
        </div>
      </ThemeCard>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5">
        {(
          [
            {
              group: 'Capture',
              items: [
                { id: 'overview', label: 'Quick Add', icon: Plus },
                { id: 'inbox', label: `Inbox (${insights.inboxPending})`, icon: Inbox },
              ],
            },
            {
              group: 'Knowledge',
              items: [
                { id: 'library', label: 'Library', icon: BookmarkCheck },
                { id: 'unified', label: `Unified (${(store.unifiedMemories || []).length})`, icon: Search },
                { id: 'lessons', label: 'Lessons', icon: Lightbulb },
                { id: 'context_map', label: 'Context & Map', icon: GitBranch },
              ],
            },
            {
              group: 'Reflect',
              items: [
                { id: 'reflections', label: 'Reflection Center', icon: Sparkles },
                { id: 'timeline', label: 'Timeline', icon: History },
                { id: 'review', label: `Review (${dueMemories.length})`, icon: RotateCcw },
                { id: 'insights', label: 'Insights', icon: BarChart3 },
                { id: 'intelligence', label: 'Memory Center', icon: Sparkles },
              ],
            },
            {
              group: 'Manage',
              items: [
                { id: 'archive', label: 'Archive', icon: Archive },
                { id: 'backup', label: 'Backup', icon: Download },
                { id: 'sync', label: 'Sync & Gatekeeper', icon: Sparkles },
              ],
            },
          ] as const
        ).map((sec) => (
          <div
            key={sec.group}
            className="p-2 rounded-xl border border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)]/50 space-y-1.5"
          >
            <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-[var(--ff-text-muted)]">
              {sec.group}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {sec.items.map((t) => {
                const Icon = t.icon;
                return (
                  <ThemeButton key={t.id} variant={tab === t.id ? 'primary' : 'secondary'} size="sm" onClick={() => setTab(t.id)}>
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </ThemeButton>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {tab === 'intelligence' && <MemoryCenterPanel uid={uid} />}
      {tab === 'reflections' && <ReflectionCenterPanel uid={uid} />}

      {tab === 'overview' && (
        <ThemeCard className="p-5 space-y-3">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Save a Personal Memory</h3>
          <form onSubmit={handleAddMemory} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            <ThemeInput placeholder="Title *" value={memTitle} onChange={(e) => setMemTitle(e.target.value)} />
            <select
              value={memCat}
              onChange={(e) => setMemCat(e.target.value)}
              className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              {allCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <select
              value={memImportance}
              onChange={(e) => setMemImportance(e.target.value as MemoryImportance)}
              className="h-10 rounded-xl px-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
            >
              <option value="low">Importance: Low</option>
              <option value="normal">Importance: Normal</option>
              <option value="high">Importance: High</option>
              <option value="critical">Importance: Critical</option>
            </select>
            <ThemeInput placeholder="Topic ID (exact match, optional)" value={memTopic} onChange={(e) => setMemTopic(e.target.value)} />
            <ThemeInput placeholder="Tags (comma separated)" value={memTags} onChange={(e) => setMemTags(e.target.value)} />
            <ThemeInput placeholder="Conflict Key (optional)" value={memKey} onChange={(e) => setMemKey(e.target.value)} />
            <textarea
              rows={3}
              value={memContent}
              onChange={(e) => setMemContent(e.target.value)}
              placeholder="Write what you want to remember (never store passwords or tokens)..."
              className="sm:col-span-2 lg:col-span-3 rounded-xl p-3 ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] text-xs"
            />
            <ThemeButton type="submit" variant="primary" size="sm">
              <Sparkles className="w-3.5 h-3.5" /> Save Memory Locally
            </ThemeButton>
          </form>
        </ThemeCard>
      )}

      {tab === 'unified' && <UnifiedMemoryLibraryView store={store} />}

      {tab === 'library' && (
        <div className="space-y-3">
          <div className="relative max-w-sm">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ff-text-muted)]" />
            <ThemeInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search local memories..." className="pl-8 text-xs" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {visibleMemories.map((m) => (
              <ThemeCard key={m.id} className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[var(--ff-text-primary)]">{m.title}</h4>
                    <span className="text-[10px] font-mono text-[var(--ff-text-muted)]">
                      {m.category} · {m.source.replace(/_/g, ' ')} · v{m.version}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => persist({ ...store, memories: store.memories.map((x) => (x.id === m.id ? { ...x, pinned: !x.pinned } : x)) })}
                      className="p-1.5 rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
                      title="Pin"
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => persist({ ...store, memories: store.memories.map((x) => (x.id === m.id ? { ...x, archived: true } : x)) })}
                      className="p-1.5 rounded-lg text-[var(--ff-text-muted)] hover:bg-[var(--ff-surface-muted)]"
                      title="Archive"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => persist(deletePersonalMemory(store, uid, m.id))}
                      className="p-1.5 rounded-lg text-rose-700 dark:text-rose-300 hover:bg-rose-500/10"
                      title="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-[var(--ff-text-secondary)] whitespace-pre-wrap">{m.content}</p>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] font-mono text-[var(--ff-text-muted)]">
                  <span>
                    Captured {m.createdAt.slice(0, 10)} · Updated {m.updatedAt.slice(0, 10)}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {typeof m.occurrenceCount === 'number' && m.occurrenceCount > 0 && (
                      <ThemeBadge tone={m.occurrenceCount >= 2 ? 'warning' : 'neutral'}>
                        {m.occurrenceCount}x
                      </ThemeBadge>
                    )}
                    <ThemeBadge tone={m.resolved ? 'success' : 'info'}>
                      {m.observationKind
                        ? `${m.observationKind} (${Math.round((m.confidence ?? 1) * 100)}%)`
                        : m.status}
                    </ThemeBadge>
                  </div>
                </div>
              </ThemeCard>
            ))}
          </div>
        </div>
      )}

      {tab === 'inbox' && (
        <ThemeCard className="p-5 space-y-3 text-xs">
          <form onSubmit={handleInboxCapture} className="flex flex-wrap gap-2">
            <ThemeInput placeholder="Quick Inbox title..." value={inbTitle} onChange={(e) => setInbTitle(e.target.value)} className="flex-1 min-w-[180px]" />
            <ThemeInput placeholder="Short content..." value={inbContent} onChange={(e) => setInbContent(e.target.value)} className="flex-1 min-w-[200px]" />
            <ThemeButton type="submit" variant="primary" size="sm">Capture</ThemeButton>
          </form>
          <div className="divide-y divide-[var(--ff-border-color)]/60">
            {store.inbox.filter((i) => !i.archived).map((i) => (
              <div key={i.id} className="py-2 flex items-center justify-between gap-2">
                <span><strong>{i.title}</strong> — {i.content}</span>
                <ThemeButton
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    const added = addPersonalMemory(store, uid, { title: i.title, content: i.content, category: 'Ideas and Notes', source: 'inbox_classified' }, todayStr);
                    persist({ ...added.store, inbox: added.store.inbox.map((x) => (x.id === i.id ? { ...x, archived: true } : x)) });
                    showToast('Classified into Memory Library', 'success');
                  }}
                >
                  Move to Library
                </ThemeButton>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {tab === 'lessons' && (
        <ThemeCard className="p-5 space-y-3 text-xs">
          <form onSubmit={handleAddLesson} className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <ThemeInput placeholder="Lesson title *" value={lesTitle} onChange={(e) => setLesTitle(e.target.value)} />
            <ThemeInput placeholder="Topic ID (optional)" value={lesTopic} onChange={(e) => setLesTopic(e.target.value)} />
            <ThemeInput placeholder="What happened?" value={lesHappened} onChange={(e) => setLesHappened(e.target.value)} />
            <ThemeInput placeholder="What should I remember? *" value={lesRemember} onChange={(e) => setLesRemember(e.target.value)} />
            <ThemeButton type="submit" variant="primary" size="sm">Save Lesson</ThemeButton>
          </form>
          <div className="divide-y divide-[var(--ff-border-color)]/60">
            {store.lessons.map((l) => (
              <div key={l.id} className="py-2">
                <div className="font-bold">{l.title}</div>
                <div className="text-[var(--ff-text-secondary)]">Remember: {l.whatIShouldRemember}</div>
              </div>
            ))}
          </div>
        </ThemeCard>
      )}

      {tab === 'context_map' && (
        <ThemeCard className="p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Context Memory &amp; Before You Start Lookup</h3>
          <div className="flex flex-wrap gap-2">
            <ThemeInput placeholder="Exact Topic ID (e.g. os_cpu)" value={ctxTopic} onChange={(e) => setCtxTopic(e.target.value)} className="max-w-xs" />
            <ThemeInput placeholder="Exact Tag" value={ctxTag} onChange={(e) => setCtxTag(e.target.value)} className="max-w-xs" />
          </div>
          <div className="text-[var(--ff-text-secondary)]">
            Matched: <strong>{contextResults.memories.length}</strong> memories, <strong>{contextResults.lessons.length}</strong> lessons, <strong>{contextResults.dueReviewsCount}</strong> due reviews.
          </div>
          <div className="text-[11px] font-mono text-[var(--ff-text-muted)]">
            Explicit relationship edges stored: {store.relationships.length}
          </div>
        </ThemeCard>
      )}

      {tab === 'timeline' && (
        <ThemeCard className="p-5 space-y-2 text-xs">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Memory Timeline ({store.timeline.length})</h3>
          {store.timeline.slice(0, 30).map((ev) => (
            <div key={ev.id} className="py-1.5 border-b border-[var(--ff-border-color)]/40 flex items-center justify-between gap-2">
              <span><strong>{ev.title}</strong> · {ev.eventType.replace(/_/g, ' ')}</span>
              <span className="font-mono text-[10px] text-[var(--ff-text-muted)]">{ev.dateKey}</span>
            </div>
          ))}
        </ThemeCard>
      )}

      {tab === 'review' && (
        <div className="space-y-2.5">
          {dueMemories.length === 0 ? (
            <ThemeCard className="p-6 text-center text-xs text-emerald-700 dark:text-emerald-300">No memories due today.</ThemeCard>
          ) : (
            dueMemories.map((m) => (
              <ThemeCard key={m.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold">{m.title}</div>
                  <div className="text-[11px] text-[var(--ff-text-muted)]">Interval: {m.reviewIntervalDays}d</div>
                </div>
                <div className="flex gap-1.5">
                  <ThemeButton variant="secondary" size="sm" onClick={() => persist(reviewPersonalMemory(store, uid, m.id, 'needs_practice', todayStr))}>Practice (1d)</ThemeButton>
                  <ThemeButton variant="secondary" size="sm" onClick={() => persist(reviewPersonalMemory(store, uid, m.id, 'review_later', todayStr))}>Later</ThemeButton>
                  <ThemeButton variant="primary" size="sm" onClick={() => persist(reviewPersonalMemory(store, uid, m.id, 'learned', todayStr))}>Learned</ThemeButton>
                </div>
              </ThemeCard>
            ))
          )}
        </div>
      )}

      {tab === 'insights' && (
        <ThemeCard className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div><div className="text-[var(--ff-text-muted)]">Total Active</div><div className="text-lg font-mono font-bold">{insights.totalMemories}</div></div>
          <div><div className="text-[var(--ff-text-muted)]">Pinned</div><div className="text-lg font-mono font-bold">{insights.pinned}</div></div>
          <div><div className="text-[var(--ff-text-muted)]">Learned</div><div className="text-lg font-mono font-bold text-emerald-700 dark:text-emerald-300">{insights.learned}</div></div>
          <div><div className="text-[var(--ff-text-muted)]">Cleanup Candidates</div><div className="text-lg font-mono font-bold text-amber-700 dark:text-amber-300">{insights.cleanupCandidates}</div></div>
        </ThemeCard>
      )}

      {tab === 'archive' && (
        <ThemeCard className="p-5 space-y-2 text-xs">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Archive &amp; Cleanup Center</h3>
          {store.memories.filter((m) => m.archived).map((m) => (
            <div key={m.id} className="py-2 flex items-center justify-between gap-2 border-b border-[var(--ff-border-color)]/40">
              <span>{m.title}</span>
              <div className="flex gap-1.5">
                <ThemeButton variant="secondary" size="sm" onClick={() => persist({ ...store, memories: store.memories.map((x) => (x.id === m.id ? { ...x, archived: false } : x)) })}>Restore</ThemeButton>
                <button type="button" onClick={() => persist(deletePersonalMemory(store, uid, m.id))} className="p-1.5 rounded text-rose-700 dark:text-rose-300 hover:bg-rose-500/10" title="Delete permanently"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          ))}
        </ThemeCard>
      )}

      {tab === 'sync' && (
        <MemorySyncCenter uid={uid} store={store} onStoreUpdated={persist} />
      )}

      {tab === 'backup' && (
        <ThemeCard className="p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">Local JSON Backup &amp; Safe Merge Restore</h3>
          <div className="flex flex-wrap gap-2">
            <ThemeButton variant="primary" size="sm" onClick={handleExport}>
              <Download className="w-3.5 h-3.5" /> Export Backup JSON
            </ThemeButton>
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-dashed border-[var(--ff-border-color)] cursor-pointer font-semibold">
              <Upload className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" /> {isRestoring ? 'Restoring...' : 'Restore JSON'}
              <input type="file" accept="application/json" onChange={handleRestore} disabled={isRestoring} className="hidden" />
            </label>
          </div>
          <p className="text-[11px] text-[var(--ff-text-muted)]">
            Zero Firestore writes. Local storage is browser-origin only — export backups periodically.
          </p>
        </ThemeCard>
      )}
    </div>
  );
};

export default PersonalMemoryOSView;
